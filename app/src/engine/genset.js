// genset.js: linear-fuel-curve genset, minimum load, fuel inventory, emergency-only default, run-hours limits.
// Owner: storage-generation-modeler (Henrik). Contract: app/docs/adr/0002-contracts.md §3.4. REQ-ENG-07, REQ-ENG-08.
// Pure and deterministic: no clock, no randomness, no rounding.
//
// ---- Equations --------------------------------------------------------------------------------
//   F(p) = F0*Y + F1*p   [gal/h], p > 0 (counted whenever running), Y = rated_kw      docs/05 §5.1 [S21 M]
//   p in {0} U [min_ratio*Y, Y]                                                       docs/05 §5.5 hard constraint
//   LF: p = clamp(request, p_min, Y) when request > 0 ; CC: p = Y when running ; request <= 0 -> p = 0
//   Tank limit: F(p)*1h <= fuel_gal  ->  p <= (fuel_gal - F0*Y)/F1. If that cap is below p_min, p = 0.
//   excess_kw = max(0, p - max(request, 0))   (charges the battery or is curtailed)
// ---- Emergency-only (REQ-ENG-08) ----------------------------------------------------------------
//   40 CFR 60 Subpart IIII: <= 100 h/yr maintenance/readiness, of which <= 50 h non-emergency [S35 H].
//   gensetStep() itself is mode-agnostic; the DISPATCHER decides whether to call it for a grid-connected hour.
//   Use gensetMayRun() for that decision: true only in islanded hours, test hours, or permitted economic dispatch.
import { EngineError, warn } from './errors.js';

export const GENSET_LIMITS = Object.freeze({
  maintenance_total_h_per_yr: 100, // [S35 H]
  non_emergency_h_per_yr: 50, // [S35 H]
});
// Default test schedule: Wednesday 10:00 LST, then 11:00, ... only if more than one slot per week is needed.
export const TEST_WEEKDAY = 3; // 0 = Sunday
export const TEST_START_HOUR = 10;

function fail(code, path, message, details) {
  return new EngineError(code, path, message, details);
}
function finite(x, path) {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw fail('NON_FINITE', path, `${path} must be a finite number`, { value: x });
  return x;
}

// NFPA 110 Class = minimum hours the stored fuel must run the genset (Class 72 -> 72 h). Number or numeric string; else null.
function parseNfpa110Class(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? Number(v.trim()) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

export function makeGensetParams({
  rated_kw, tank_gal, fuel = 'diesel', f0_gal_per_h_per_kw, f1_gal_per_kwh, min_load_ratio,
  dispatch_mode = 'emergency_only', permit_non_emergency_tier4 = false, spinning_reserve_fraction = 0.10,
  test_hours_per_yr = 0, nfpa110_class = null,
}) {
  for (const [k, v] of [['rated_kw', rated_kw], ['tank_gal', tank_gal], ['f0_gal_per_h_per_kw', f0_gal_per_h_per_kw],
    ['f1_gal_per_kwh', f1_gal_per_kwh], ['min_load_ratio', min_load_ratio],
    ['spinning_reserve_fraction', spinning_reserve_fraction], ['test_hours_per_yr', test_hours_per_yr]]) {
    finite(v, `design.genset.${k}`);
  }
  if (rated_kw < 0 || tank_gal < 0 || f0_gal_per_h_per_kw < 0 || f1_gal_per_kwh < 0) {
    throw fail('CONSTRAINT', 'design.genset', 'genset rated_kw, tank_gal, f0 and f1 must be >= 0');
  }
  if (!(min_load_ratio >= 0 && min_load_ratio <= 1)) {
    throw fail('CONSTRAINT', 'design.genset.min_load_ratio', 'genset min_load_ratio must be in [0, 1]');
  }
  if (dispatch_mode !== 'emergency_only' && dispatch_mode !== 'economic') {
    throw fail('CONSTRAINT', 'design.genset.dispatch_mode', "genset dispatch_mode must be 'emergency_only' or 'economic'");
  }
  if (rated_kw > 0 && !(tank_gal > 0)) {
    throw fail('GENSET_TANK_REQUIRED', 'design.genset.tank_gal', 'genset tank_gal must be > 0 when rated_kw > 0 (REQ-ENG-07 AC4)');
  }
  if (dispatch_mode === 'economic' && permit_non_emergency_tier4 !== true) {
    throw fail('CONSTRAINT', 'design.genset.dispatch_mode', "economic dispatch requires permit_non_emergency_tier4 = true (REQ-NEG-06)");
  }
  const present = rated_kw > 0;
  // nfpa110_class: minimum run hours on stored fuel (Class 8/24/48/72/96...); optional user input, status V.
  const cls = parseNfpa110Class(nfpa110_class);
  return {
    present,
    rated_kw: present ? rated_kw : 0,
    p_min_kw: present ? min_load_ratio * rated_kw : 0,
    tank_gal: present ? tank_gal : 0,
    fuel,
    f0: f0_gal_per_h_per_kw,
    f1: f1_gal_per_kwh,
    min_load_ratio,
    dispatch_mode,
    economic_allowed: present && dispatch_mode === 'economic' && permit_non_emergency_tier4 === true,
    spinning_reserve_fraction,
    test_hours_per_yr,
    nfpa110_class_h: cls,
  };
}

/** Fuel burn in gal/h at output p_kw: 0 when not running (p <= 0), else F0*Y + F1*p. */
export function fuelRateGalPerH(params, p_kw) {
  finite(p_kw, 'genset.p_kw');
  if (!params.present || p_kw <= 0) return 0;
  return params.f0 * params.rated_kw + params.f1 * p_kw;
}

/** Fuel-per-kWh efficiency at full load, kWh/gal (plausibility band 12-16 for diesel, docs/05 §5.1). */
export function fullLoadKwhPerGal(params) {
  const f = fuelRateGalPerH(params, params.rated_kw);
  return f > 0 ? params.rated_kw / f : 0;
}

/**
 * May the genset run this hour? Emergency-only default: only islanded hours or test hours (REQ-ENG-08 AC1).
 * Economic dispatch in a grid-connected hour needs params.economic_allowed.
 */
export function gensetMayRun(params, { islanded = false, is_test_hour = false } = {}) {
  if (!params.present) return false;
  return Boolean(islanded) || Boolean(is_test_hour) || params.economic_allowed;
}

/** One hour. strategy 'LF' | 'CC'. Never exceeds the tank; p is 0 or in [p_min, rated]. */
export function gensetStep(params, fuel_gal, request_kw, strategy) {
  finite(fuel_gal, 'genset.fuel_gal');
  finite(request_kw, 'genset.request_kw');
  if (strategy !== 'LF' && strategy !== 'CC') throw fail('CONSTRAINT', 'genset.strategy', "strategy must be 'LF' or 'CC'");
  const idle = { p_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel_gal, running: false, excess_kw: 0 };
  if (!params.present || request_kw <= 0 || fuel_gal <= 0) return idle;

  let p = strategy === 'CC' ? params.rated_kw : Math.min(params.rated_kw, Math.max(request_kw, params.p_min_kw));
  // Tank limit for a 1 h step.
  const fixed = params.f0 * params.rated_kw;
  if (fixed + params.f1 * p > fuel_gal) {
    p = params.f1 > 0 ? (fuel_gal - fixed) / params.f1 : 0;
  }
  if (!(p >= params.p_min_kw) || p <= 0) return idle; // tank cannot support the minimum-load hour (REQ-NEG-05)
  const used = Math.min(fuel_gal, fixed + params.f1 * p);
  return {
    p_kw: p,
    fuel_used_gal: used,
    fuel_gal_next: Math.max(0, fuel_gal - used),
    running: true,
    excess_kw: Math.max(0, p - request_kw),
  };
}

/**
 * Test hours: Uint8Array(8760), 1 = test run. Default 1 h/week: Wednesday 10:00 LST, first N Wednesdays of the year
 * (N = floor(test_hours_per_yr)). If more than one slot per week is needed (N > number of Wednesdays), the
 * following hours (11:00, 12:00, ...) of every Wednesday fill in, week order within each hour. Max 14 slots/week.
 */
export function testSchedule({ calendar, test_hours_per_yr }) {
  finite(test_hours_per_yr, 'genset.test_hours_per_yr');
  if (test_hours_per_yr < 0) throw fail('CONSTRAINT', 'design.genset.test_hours_per_yr', 'test_hours_per_yr must be >= 0');
  const n = calendar.weekday.length;
  if (n !== 8760 || calendar.hour_of_day.length !== 8760) throw fail('LENGTH', 'calendar', 'calendar arrays must have length 8760');
  const out = new Uint8Array(8760);
  let left = Math.floor(test_hours_per_yr);
  for (let slot = 0; slot < 14 && left > 0; slot += 1) {
    const hod = TEST_START_HOUR + slot;
    for (let h = 0; h < 8760 && left > 0; h += 1) {
      if (calendar.weekday[h] === TEST_WEEKDAY && calendar.hour_of_day[h] === hod) {
        out[h] = 1;
        left -= 1;
      }
    }
  }
  return out;
}

/**
 * Tank run hours at constant output p_kw: H = tank_gal / F(p), F(p) = F0*Y + F1*p [gal/h]. Infinity if burn is 0.
 */
export function tankRunHours(params, p_kw) {
  const f = fuelRateGalPerH(params, p_kw);
  return f > 0 ? params.tank_gal / f : Infinity;
}

/**
 * Static warnings from the genset configuration.
 * opts.critical_kw (optional): design critical load; the tank is also checked at that output (clamped to [p_min, rated]).
 * NFPA 110 Class check: H_rated = tank/F(Y) and H_crit = tank/F(P_crit) must each be >= Class hours. Status V.
 */
export function gensetWarnings(params, opts = {}) {
  const w = [];
  if (!params.present) return w;
  if (params.economic_allowed) {
    w.push(warn('PERMIT_AHJ_CONFIRM', 'genset',
      'Genset economic dispatch assumes a non-emergency, Tier 4 permitted engine. The air permit and the engine tier are for the air regulator to confirm; whether non-emergency operation is allowed at the site is for the AHJ to confirm. The codes reviewer must also confirm.'));
  }
  if (params.test_hours_per_yr > GENSET_LIMITS.maintenance_total_h_per_yr) {
    w.push(warn('TEST_HOURS_LIMIT', 'genset',
      `Genset test hours (${params.test_hours_per_yr} h/yr) exceed the 100 h/yr maintenance and readiness limit of 40 CFR 60 Subpart IIII [S35]. The air regulator sets and enforces run-hour limits; confirm with the air permit.`));
  }
  const cls = params.nfpa110_class_h;
  if (cls) {
    const checks = [['rated load', params.rated_kw]];
    const pc = opts.critical_kw;
    if (typeof pc === 'number' && Number.isFinite(pc) && pc > 0) {
      checks.push(['design critical load', Math.min(params.rated_kw, Math.max(pc, params.p_min_kw))]);
    }
    const short = checks.map(([label, p]) => ({ label, p, h: tankRunHours(params, p) })).filter((c) => c.h < cls);
    if (short.length) {
      const detail = short.map((c) => `${String(Math.round(c.h * 10) / 10)} h at ${c.label} (${String(Math.round(c.p))} kW)`).join('; ');
      w.push(warn('GENSET_TANK_BELOW_NFPA110_CLASS', 'genset',
        `Genset tank (${params.tank_gal} gal) runs ${detail}, below the NFPA 110 Class ${cls} minimum of ${cls} h on stored fuel (status V, unverified). Confirm with PE/AHJ.`));
    }
  }
  return w;
}

/** Annual run-hours check from dispatch totals (REQ-ENG-08): total maintenance/readiness <= 100 h, non-emergency <= 50 h [S35 H]. */
export function runHoursWarnings({ test_hours, non_emergency_hours = 0 }) {
  const w = [];
  if (test_hours + non_emergency_hours > GENSET_LIMITS.maintenance_total_h_per_yr) {
    w.push(warn('TEST_HOURS_LIMIT', 'genset',
      `Genset non-emergency run hours (${test_hours + non_emergency_hours} h/yr) exceed the 100 h/yr limit [S35]; the air regulator governs run-hour limits.`));
  }
  if (non_emergency_hours > GENSET_LIMITS.non_emergency_h_per_yr) {
    w.push(warn('NON_EMERGENCY_HOURS_LIMIT', 'genset',
      `Genset non-emergency hours (${non_emergency_hours} h/yr) exceed the 50 h/yr limit [S35]; the air regulator governs run-hour limits.`));
  }
  return w;
}
