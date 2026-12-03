// load.js: load ingestion, critical-load resolution and load statistics.
// Owner: load-resilience-analyst (Amara). Contract: app/docs/adr/0002-contracts.md §3.2.
// Sources: docs/03 §3.1 (load tiers) [S24 H], §3.2 (critical load), §3.6 (failure modes);
//          REQ-ENG-01, REQ-ENG-04, REQ-DAT-02, REQ-NEG-02, REQ-NEG-03.
// Pure and deterministic: no Date, no Math.random, no I/O. Never rounds.

import { EngineError } from './errors.js';

export const HOURS_PER_YEAR = 8760;
export const CSV_MAX_BYTES = 10 * 1024 * 1024; // same value as schema.js (ADR §1.1); kept local to avoid a cycle
export const LOAD_MAX_KW = 100000; // ADR §1.2 hourly_kw ≤ 100000

// Cumulative hours at the start of each month, non-leap (index m-1 .. m bounds month m). Same values as time.js.
const MONTH_START_HOUR = Object.freeze([
  0, 744, 1416, 2160, 2880, 3624, 4344, 5088, 5832, 6552, 7296, 8016, 8760,
]);

const CRITICAL_MODES = Object.freeze(['percent', 'flat_kw', 'series']);

function engineError(code, path, message, details) {
  return new EngineError(code, path, message, details);
}

function w(code, severity, message, result_key) {
  const o = { code, severity, module: 'load', message };
  if (result_key) o.result_key = result_key;
  return o;
}

// ---------------------------------------------------------------------------
// Load-data tier flag (docs/03 §3.1). Carried into labels by index.js.
// ---------------------------------------------------------------------------

export const LOAD_TIERS = Object.freeze({
  L1: { tier: 'L1', screening: false, label: 'Utility interval data (hourly, 12 months)' },
  L2: { tier: 'L2', screening: false, label: 'Building automation / submeter data' },
  synthetic: { tier: 'synthetic', screening: true, label: 'Sample or modelled load, not metered at this site (screening estimate)' },
  modelled: { tier: 'modelled', screening: true, label: 'Modelled load from public or simulated data, not metered at this site (screening estimate)' },
});

/** Tier flag. L3/L4 are rejected in v1 (REQ-NEG-02) so they throw. Returns a fresh plain object. */
export function describeLoadTier(tier) {
  const t = typeof tier === 'string' && Object.prototype.hasOwnProperty.call(LOAD_TIERS, tier) ? LOAD_TIERS[tier] : null;
  if (!t) throw engineError('LOAD_TIER', 'site.load.tier', `Load tier "${String(tier).slice(0, 40)}" is not supported in v1 (allowed: L1, L2, modelled, synthetic).`);
  return { ...t };
}

// ---------------------------------------------------------------------------
// Critical load (docs/03 §3.2, REQ-ENG-04)
// ---------------------------------------------------------------------------

function unwrap(x) {
  return x !== null && typeof x === 'object' && 'value' in x ? x.value : x;
}

function checkLen(a, name) {
  if (a === null || a === undefined || typeof a.length !== 'number' || a.length !== HOURS_PER_YEAR) {
    throw engineError('LENGTH', name, `${name} must have exactly ${HOURS_PER_YEAR} values.`, { got: a && a.length });
  }
}

/**
 * Resolve the critical load series by mode and clip it to the site load (REQ-ENG-04 AC3).
 * Never falls back to the full load: a missing/invalid mode throws CRITICAL_LOAD_REQUIRED (REQ-ENG-04 AC2).
 */
export function resolveCriticalLoad({ site_kw, mode, percent, flat_kw, hourly_kw }) {
  checkLen(site_kw, 'site_kw');
  if (!CRITICAL_MODES.includes(mode)) {
    throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.mode', 'A critical-load definition (percent, flat_kw or series) is required for resilience analysis.');
  }
  const crit = new Float64Array(HOURS_PER_YEAR);
  if (mode === 'percent') {
    const p = unwrap(percent);
    if (typeof p !== 'number' || !(p > 0 && p <= 1)) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.percent', 'Critical-load percent must be a fraction in (0, 1].', { value: p });
    }
    for (let h = 0; h < HOURS_PER_YEAR; h++) crit[h] = site_kw[h] * p;
  } else if (mode === 'flat_kw') {
    if (typeof flat_kw !== 'number' || !(flat_kw >= 0) || !Number.isFinite(flat_kw)) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.flat_kw', 'Critical-load flat kW must be a non-negative number.', { value: flat_kw });
    }
    crit.fill(flat_kw);
  } else {
    if (hourly_kw === null || hourly_kw === undefined) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.hourly_kw', 'Critical-load series mode requires an 8,760-value series.');
    }
    checkLen(hourly_kw, 'critical.hourly_kw');
    for (let h = 0; h < HOURS_PER_YEAR; h++) crit[h] = hourly_kw[h];
  }

  let clipped = 0;
  for (let h = 0; h < HOURS_PER_YEAR; h++) {
    if (crit[h] > site_kw[h]) {
      crit[h] = site_kw[h];
      clipped++;
    }
  }
  const warnings = [];
  if (clipped > 0) {
    warnings.push(w('CRITICAL_CLIPPED', 'warn', `Critical load exceeded the site load in ${clipped} hour(s) and was clipped to the site load.`, 'annual.critical_kwh'));
  }
  return { critical_kw: crit, clipped_hours: clipped, warnings };
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/**
 * Load statistics. Contract fields: annual_kwh, peak_kw, peak_hour (first maximum), average_kw, min_kw.
 * Extras (additive): load_factor = average/peak (0 when peak = 0), monthly_peak_kw[12], monthly_peak_hour[12], monthly_kwh[12].
 */
export function loadStats(kw) {
  checkLen(kw, 'load');
  let sum = 0;
  let peak = -Infinity;
  let peakHour = 0;
  let min = Infinity;
  const monthlyPeak = new Array(12).fill(0);
  const monthlyPeakHour = new Array(12).fill(0);
  const monthlyKwh = new Array(12).fill(0);
  for (let m = 0; m < 12; m++) {
    let mp = -Infinity;
    let mh = MONTH_START_HOUR[m];
    let ms = 0;
    for (let h = MONTH_START_HOUR[m]; h < MONTH_START_HOUR[m + 1]; h++) {
      const v = kw[h];
      ms += v;
      if (v > mp) { mp = v; mh = h; }
      if (v < min) min = v;
    }
    monthlyPeak[m] = mp;
    monthlyPeakHour[m] = mh;
    monthlyKwh[m] = ms;
    sum += ms;
    if (mp > peak) { peak = mp; peakHour = mh; }
  }
  const average = sum / HOURS_PER_YEAR;
  return {
    annual_kwh: sum,
    peak_kw: peak,
    peak_hour: peakHour,
    average_kw: average,
    min_kw: min,
    load_factor: peak > 0 ? average / peak : 0,
    monthly_peak_kw: monthlyPeak,
    monthly_peak_hour: monthlyPeakHour,
    monthly_kwh: monthlyKwh,
  };
}

/**
 * Convenience bundle for index.js: statistics for site and critical load plus the tier flag.
 * `tier` ∈ 'L1'|'L2'|'modelled'|'synthetic'.
 */
export function summarizeLoad({ site_kw, critical_kw, tier }) {
  return {
    tier: describeLoadTier(tier),
    site: loadStats(site_kw),
    critical: loadStats(critical_kw),
    critical_fraction_of_energy: (() => {
      const s = loadStats(site_kw).annual_kwh;
      return s > 0 ? loadStats(critical_kw).annual_kwh / s : 0;
    })(),
  };
}
