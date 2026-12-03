// index.js: runAnalysis composition (ADR 0002 §3.12) -> Result (§4).
// Owner: dispatch-optimization-engineer (Ingrid).
// Pipeline (fixed order): validateAll -> unwrap + provenance + calendar -> critical load, PV y1 -> battery/genset params,
// test schedule, rate index -> baseline bill -> y1 dispatch + bill -> outage sim -> years 2..N (degrade, re-dispatch,
// bill) -> capex, ITC, finance -> emissions (y1) -> assemble, typed arrays -> number[], finite check.
// Only this file and schema.js handle Quantities; every module below receives plain numbers.
// Pure and deterministic: inputs are never mutated; no clock, no randomness, no I/O; no rounding.
//
// options.fast (sizing screen, ADR §3.12): year-1 dispatch only with a 0.05 kW peak-target tolerance; years 2..N reuse
// year-1 bill savings scaled by the PV degradation factor of that year when PV is present (BESS SOH and replacements
// still follow degradeBattery with the year-1 FEC); outage curve only up to the goal duration. Flagged by the info
// warning FAST_MODE. The UI's design result never uses fast mode.

import { validateAll, unwrapQuantities, collectQuantities, val, SCHEMA_VERSIONS } from './schema.js';
import { EngineError, warn } from './errors.js';
import { buildCalendar } from './time.js';
import { resolveCriticalLoad, loadStats, describeLoadTier } from './load.js';
import { pvHourly, pvDegradationFactor } from './pv.js';
import { resolvePvProfile } from '../data/pv/index.js';
import { makeBatteryParams, degradeBattery } from './battery.js';
import { makeGensetParams, testSchedule, gensetWarnings, runHoursWarnings } from './genset.js';
import { buildRateIndex, computeBill } from './tariff.js';
import { runDispatch } from './dispatch.js';
import { simulateOutages, MAX_OUTAGE_H } from './outage.js';
import { computeItc } from './incentives.js';
import { buildCapexLines, runFinance, checkCapexGuards } from './finance.js';
import { computeEmissions, emissionsWarnings, EGRID2023 } from './emissions.js';
import { DEFAULT_LABELS, DEFAULT_SPINNING_RESERVE_FRACTION } from '../data/defaults.js';

export const ENGINE_VERSION = '1.0.0';
const N = 8760;
const FAST_PEAK_TOL_KW = 0.05;
// Years 2..N: 1e-3 kW peak-target tolerance (performance budget, ADR §3.12); demand-charge effect <= 12 × 1e-3 kW ×
// (facility + on-peak rate) per year, i.e. about $0.20/yr on the sample tariff. Year 1 uses 1e-6 kW.
const LATER_YEAR_PEAK_TOL_KW = 1e-3;

function batteryParamsFor(bess, soh) {
  if (!(bess.kw > 0 && bess.kwh_usable > 0)) return null;
  const p = makeBatteryParams({
    kwh_usable: bess.kwh_usable, kwh_nameplate: bess.kwh_nameplate, kw: bess.kw, rte_ac: bess.rte_ac,
    soc_min: bess.soc_min, soc_max: bess.soc_max, resilience_soc_floor: bess.resilience_soc_floor ?? null,
    aux_fraction: bess.aux_fraction, soh,
  });
  // Grace F-04: carry design.bess.grid_forming (default true when absent) onto the params object; outage.js and
  // dispatch.islandedStep both use grid-forming = present && kw > 0 && grid_forming !== false.
  return { ...p, grid_forming: bess.grid_forming !== false };
}

function gensetParamsFor(g, rated_kw, tank_gal, spinning_reserve_fraction) {
  if (!(rated_kw > 0)) return null;
  return makeGensetParams({
    rated_kw, tank_gal, fuel: g.fuel, f0_gal_per_h_per_kw: g.f0_gal_per_h_per_kw, f1_gal_per_kwh: g.f1_gal_per_kwh,
    min_load_ratio: g.min_load_ratio, dispatch_mode: g.dispatch_mode, permit_non_emergency_tier4: g.permit_non_emergency_tier4 === true,
    spinning_reserve_fraction, test_hours_per_yr: g.test_hours_per_yr, // V2-15 resolved value (informational here)
    nfpa110_class: g.nfpa110_class ?? null, // Grace F-07 / Henrik: tank-hours check vs NFPA 110 Class [S51 M], user/V
  });
}

/**
 * Analysis year for BENCHMARK_STALE (Ruth F-7): assumptions.analysis_year when given, else the year of
 * assumptions.itc.begin_construction ('YYYY-...'), else null (no staleness check). Deterministic: never the clock.
 */
export function analysisYear(A) {
  if (Number.isInteger(A.analysis_year)) return A.analysis_year;
  const bc = A.itc && A.itc.begin_construction;
  const m = typeof bc === 'string' ? /^(\d{4})-/.exec(bc) : null;
  return m ? Number(m[1]) : null;
}

function sumArr(a) {
  let s = 0;
  for (let h = 0; h < a.length; h++) s += a[h];
  return s;
}

function monthSum(a, cal, m) {
  let s = 0;
  for (let h = cal.month_start_hour[m]; h < cal.month_start_hour[m + 1]; h++) s += a[h];
  return s;
}
function monthMax(a, cal, m) {
  let s = 0;
  for (let h = cal.month_start_hour[m]; h < cal.month_start_hour[m + 1]; h++) if (a[h] > s) s = a[h];
  return s;
}

/** Convert typed arrays to number[] and reject NaN/Infinity/undefined (ADR §0.4 rule 7). */
function toPlain(x, path) {
  if (x === undefined) throw new EngineError('UNDEFINED', path, `${path} is undefined in the Result.`);
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) throw new EngineError('NON_FINITE', path, `${path} is not finite.`);
    return x;
  }
  if (ArrayBuffer.isView(x)) x = Array.from(x);
  if (Array.isArray(x)) {
    const out = new Array(x.length);
    for (let i = 0; i < x.length; i++) out[i] = toPlain(x[i], `${path}[${i}]`);
    return out;
  }
  if (x !== null && typeof x === 'object') {
    const out = {};
    for (const k of Object.keys(x)) {
      if (x[k] === undefined) continue; // optional keys absent, never undefined values
      out[k] = toPlain(x[k], path ? `${path}.${k}` : k);
    }
    return out;
  }
  return x;
}

/**
 * V2-15 (Hana D-07): effective spinning-reserve fraction. assumptions.genset.spinning_reserve_fraction when present,
 * else the legacy design.genset.spinning_reserve_fraction when present, else the default (0.10, user, V).
 * Returns { value, from: 'assumptions' | 'design' | 'default' }. Inputs are already validated to [0, 0.5].
 */
export function resolveSpinningReserve(D, A) {
  const a = A && A.genset ? A.genset.spinning_reserve_fraction : undefined;
  if (typeof a === 'number') return { value: a, from: 'assumptions' };
  const d = D && D.genset ? D.genset.spinning_reserve_fraction : undefined;
  if (typeof d === 'number') return { value: d, from: 'design' };
  return { value: DEFAULT_SPINNING_RESERVE_FRACTION, from: 'default' };
}

/**
 * Exact sufficient condition (fast mode only): the genset alone serves every islanded hour of every start for
 * duration_h hours. Requires rated_kw >= (1 + r) x (max(critical) + battery aux) (r = spinning-reserve fraction, V2-15:
 * the genset alone then holds headroom rated - served >= r x demand, and a reserve-only commitment burns at most the
 * full-rated rate), and the smallest tank at any start hour >=
 * duration_h × full-rated fuel rate (f0·rated + f1·rated, which bounds LF and CC burn). PV and battery only reduce
 * the genset's request (outage.js hour model: PV -> BESS -> genset), so every start survives and unserved = 0.
 */
export function gensetCoversOutage(genset, battery, critical_kw, fuel_start_gal, duration_h, spinning_reserve_fraction = 0) {
  if (!genset || !genset.present) return false;
  let peak = 0;
  for (let h = 0; h < N; h++) if (critical_kw[h] > peak) peak = critical_kw[h];
  const aux = battery && battery.present ? battery.aux_kw : 0;
  if (!(genset.rated_kw >= peak + aux)) return false;
  if (spinning_reserve_fraction > 0 && !(genset.rated_kw >= (1 + spinning_reserve_fraction) * (peak + aux))) return false;
  let minFuel = Infinity;
  for (let h = 0; h < N; h++) if (fuel_start_gal[h] < minFuel) minFuel = fuel_start_gal[h];
  return minFuel >= duration_h * (genset.f0 * genset.rated_kw + genset.f1 * genset.rated_kw);
}

function coveredOutage(duration_h, maxD) {
  return {
    starts_evaluated: N, duration_h, fraction_survived: 1, worst_start_hour: 0, worst_survived_h: maxD,
    survival_by_duration: new Array(maxD).fill(1), unserved_critical_kwh_mean: 0, unserved_critical_kwh_worst: 0,
    unserved_critical_hours_mean: 0, fuel_used_gal_mean: null, fuel_used_gal_max: null,
    warnings: [warn('OUTAGE_SHORTCUT', 'index', 'Screening run: the genset alone covers critical load for the goal duration at every start hour; the outage simulation was skipped (survival is exact, fuel use not computed).', { severity: 'info' })],
  };
}

function withoutWarnings(o) {
  const out = {};
  for (const k of Object.keys(o)) if (k !== 'warnings') out[k] = o[k];
  return out;
}

/**
 * @param {object} site Site (site/1)
 * @param {object} design Design (design/1)
 * @param {object} assumptions Assumptions (assumptions/1)
 * @param {{ include_hourly?: boolean, outage_max_duration_h?: number, fast?: boolean }} options
 */
export function runAnalysis(site, design, assumptions, options = {}) {
  const v = validateAll(site, design, assumptions);
  if (!v.ok) return { schema_version: SCHEMA_VERSIONS.result, ok: false, errors: v.errors, warnings: [] };
  try {
    return compose(site, design, assumptions, options || {});
  } catch (err) {
    if (err instanceof EngineError) {
      return {
        schema_version: SCHEMA_VERSIONS.result, ok: false,
        errors: [{ code: 'ENGINE_' + err.code, path: err.path || '', message: err.message }], warnings: [],
      };
    }
    throw err;
  }
}

/** v1-feedback #9 / red-team F-3: the load data's source label, normalized as schema.js does (trimmed string or
 * null) and capped at LOAD_SOURCE_LABEL_MAX chars, so the proposal can name where modelled data came from. Text only. */
export const LOAD_SOURCE_LABEL_MAX = 200;
export function loadSourceLabel(raw) {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return t ? t.slice(0, LOAD_SOURCE_LABEL_MAX) : null;
}

function compose(site, design, assumptions, options) {
  const include_hourly = options.include_hourly !== false;
  const fast = options.fast === true;
  const warnings = [];

  // 2. Unwrap + provenance + calendar.
  const D = unwrapQuantities(design);
  const A = unwrapQuantities(assumptions);
  const provenance = [];
  for (const [obj, prefix] of [[design, 'design'], [assumptions, 'assumptions']]) {
    for (const e of collectQuantities(obj, prefix)) {
      provenance.push({ key: e.key, label: DEFAULT_LABELS[e.key] ?? e.key, value: e.value, unit: e.unit, source: e.source });
    }
  }
  const year = site.load.year ?? 2025;
  const calendar = buildCalendar({ year });
  const tier = describeLoadTier(site.load.tier);
  const load = site.load.hourly_kw;

  // 3. Critical load, PV year 1.
  const crit = resolveCriticalLoad({
    site_kw: load, mode: site.critical.mode, percent: val(site.critical.percent),
    flat_kw: site.critical.flat_kw, hourly_kw: site.critical.hourly_kw,
  });
  warnings.push(...crit.warnings);
  const pvSel = resolvePvProfile(site.pv);
  warnings.push(...pvSel.warnings);
  const pvArgs = { profile: pvSel.profile, kwdc: D.pv.kwdc, dc_ac_ratio: D.pv.dc_ac_ratio, system_loss: D.pv.system_loss, inverter_eff: D.pv.inverter_eff };
  const pv1 = pvHourly({ ...pvArgs, degradation_factor: 1 });
  warnings.push(...pv1.warnings);

  // 4. Battery / genset params, test schedule, rate index.
  const bess = D.bess;
  const gen = D.genset;
  const genRated = gen.source === 'none' ? 0 : gen.rated_kw;
  const battery1 = batteryParamsFor(bess, 1);
  const rsvRes = resolveSpinningReserve(D, A);
  const rsv = rsvRes.value;
  if (rsvRes.from === 'default') {
    // Traceability: the default applied without an input Quantity, so list it in provenance explicitly.
    provenance.push({ key: 'assumptions.genset.spinning_reserve_fraction', label: DEFAULT_LABELS['assumptions.genset.spinning_reserve_fraction'],
      value: rsv, unit: 'fraction', source: 'user' });
  }
  const genset = gensetParamsFor(gen, genRated, gen.tank_gal, rsv);
  if (genset) {
    let critPeak = 0;
    for (let h = 0; h < N; h++) if (crit.critical_kw[h] > critPeak) critPeak = crit.critical_kw[h];
    warnings.push(...gensetWarnings(genset, { critical_kw: critPeak }));
  }
  const hasExistingGenset = !!(site.existing_genset && site.existing_genset.rated_kw > 0);
  if (hasExistingGenset && gen.source !== 'existing') {
    // Decision D1 (life safety, Grace F-01): an existing emergency genset is never removed silently.
    warnings.push(warn('EXISTING_GENSET_REMOVED', 'index',
      `The site has an existing ${site.existing_genset.rated_kw} kW emergency generator, but this design ${gen.source === 'new' ? 'replaces it with a new generator' : 'has no generator'}. Removing or replacing an emergency generator needs confirmation by the licensed engineer of record and the authority having jurisdiction (NFPA 110 emergency power supply); these results assume it is gone.`,
      { severity: 'warn', result_key: 'design.genset' }));
  }
  const test_hours = genset ? testSchedule({ calendar, test_hours_per_yr: gen.test_hours_per_yr }) : new Uint8Array(N);
  const tariff = site.tariff;
  const rate_index = buildRateIndex({ tariff, calendar });
  const dispatchCfg = {
    peak_shaving: D.dispatch.peak_shaving !== false, allow_export: D.dispatch.allow_export !== false,
    export_cap_kw: D.dispatch.export_cap_kw ?? null, islanded_strategy: D.dispatch.islanded_strategy === 'CC' ? 'CC' : 'LF',
  };
  const peak_tolerance_kw = fast ? FAST_PEAK_TOL_KW : undefined;

  // 5. Baseline bill.
  const zero = new Float64Array(N);
  // Baseline genset fuel/kWh (an existing genset still runs its tests without the project).
  let fuelBefore = 0, gensetKwhBefore = 0;
  let baselineImport = load;
  if (site.existing_genset && site.existing_genset.rated_kw > 0) {
    const gb = gensetParamsFor({ ...gen, dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false }, site.existing_genset.rated_kw, site.existing_genset.tank_gal, rsv);
    const tb = testSchedule({ calendar, test_hours_per_yr: gen.test_hours_per_yr });
    const rb = runDispatch({ calendar, load_kw: load, pv_ac_kw: zero, genset: gb, rate_index, tariff,
      dispatch: { peak_shaving: false, allow_export: false, export_cap_kw: 0 }, test_hours: tb });
    fuelBefore = rb.annual.genset_fuel_gal;
    gensetKwhBefore = rb.annual.genset_kwh;
    baselineImport = rb.hourly.grid_import_kw;
  }
  // Baseline bill: load only, minus what an existing genset's test runs serve anyway (same tests on both sides, so a
  // do-nothing design shows zero savings).
  const billBefore = computeBill({ tariff, calendar, rate_index, import_kw: baselineImport, export_kw: zero });

  // 6. Year-1 dispatch and bill.
  const dispatchArgs = (pv_ac_kw, battery, tol = peak_tolerance_kw) => ({
    calendar, load_kw: load, critical_kw: crit.critical_kw, pv_ac_kw, battery, genset, rate_index, tariff,
    dispatch: dispatchCfg, test_hours, kwh_usable: bess.kwh_usable, peak_tolerance_kw: tol,
  });
  const d1 = runDispatch(dispatchArgs(pv1.ac_kw, battery1));
  warnings.push(...d1.warnings);
  warnings.push(...runHoursWarnings({ test_hours: d1.annual.test_hours, non_emergency_hours: d1.annual.non_emergency_hours }));
  const bill1 = computeBill({ tariff, calendar, rate_index, import_kw: d1.hourly.grid_import_kw, export_kw: d1.hourly.grid_export_kw });
  warnings.push(...billBefore.warnings);

  // 7. Outage simulation from the year-1 state.
  const duration_h = site.resilience_goal.duration_h;
  let maxD = fast ? duration_h : options.outage_max_duration_h ?? MAX_OUTAGE_H;
  if (maxD < duration_h) maxD = duration_h;
  const outageArgs = {
    pv_ac_kw: pv1.ac_kw, critical_kw: crit.critical_kw, e_start_kwh: d1.e_start_kwh, fuel_start_gal: d1.fuel_start_gal,
    battery: battery1, genset, strategy: dispatchCfg.islanded_strategy, duration_h, max_duration_h: maxD,
    spinning_reserve_fraction: rsv, // V2-15; the N-1 run below inherits it via the spread
  };
  const computeOutage = () => (fast && gensetCoversOutage(genset, battery1, crit.critical_kw, d1.fuel_start_gal, duration_h, rsv)
    ? coveredOutage(duration_h, maxD)
    : simulateOutages(outageArgs));
  const lazy = fast && options._lazy_outage === true;
  const out = lazy ? coveredOutage(duration_h, maxD) /* placeholder, replaced by the thunk; never returned */ : computeOutage();
  if (!lazy) warnings.push(...out.warnings);
  // Ruth F-2 / decision D4: N-1 survival = the same outage simulation with the genset failed (genset null, same
  // year-1 SOC trajectory), at the goal duration only. null when the design has no genset.
  let survivedWithoutGenset = null;
  if (genset && !lazy) {
    survivedWithoutGenset = simulateOutages({ ...outageArgs, genset: null, max_duration_h: duration_h }).fraction_survived;
  }
  const goalMin = site.resilience_goal.min_fraction_survived;
  const goalPass = out.fraction_survived >= goalMin;
  const gensetDependent = survivedWithoutGenset !== null && goalPass && !(survivedWithoutGenset >= goalMin);
  if (gensetDependent) {
    const pct = (x) => String(Math.round(x * 1000) / 10); // message text only; Result numbers are unrounded
    warnings.push(warn('GENSET_SINGLE_POINT_OF_FAILURE', 'index',
      `The resilience goal is met only because of the generator. If it fails to start or run, ${pct(survivedWithoutGenset)} % of outage start hours survive ${duration_h} h (goal ${pct(goalMin)} %). Survival assumes the generator always starts and runs.`,
      { severity: 'warn', result_key: 'outage.fraction_survived_without_genset' }));
  }

  // 8. Project years.
  const N_years = A.horizon_years;
  const degOn = A.degradation.enabled !== false;
  if (!degOn) {
    warnings.push(warn('DEGRADATION_OFF', 'index', 'PV and battery degradation are switched off; later-year savings are overstated.',
      { severity: 'warn', result_key: 'yearly' }));
  }
  if (fast) {
    warnings.push(warn('FAST_MODE', 'index', 'Screening run: year-1 dispatch only; later years scaled by PV degradation.', { severity: 'info' }));
  }
  const yearly = [];
  let soh = 1;
  let fecPrev = d1.annual.bess_fec;
  const yearRow = (y, pvf, sohY, replaced, d, bill) => ({
    year: y, pv_degradation_factor: pvf, bess_soh: sohY, bess_replaced: replaced, pv_kwh: d.annual.pv_kwh,
    bess_fec: d.annual.bess_fec, bill_before_usd: billBefore.total_usd, bill_after_usd: bill.total_usd,
    bill_savings_usd: billBefore.total_usd - bill.total_usd, genset_fuel_gal: d.annual.genset_fuel_gal,
    genset_fuel_gal_before: fuelBefore, genset_kwh: d.annual.genset_kwh, genset_kwh_before: gensetKwhBefore,
    curtailed_kwh: d.annual.curtailed_kwh,
  });
  yearly.push(yearRow(1, 1, 1, false, d1, bill1));
  for (let y = 2; y <= N_years; y++) {
    const pvf = degOn ? pvDegradationFactor({ year: y, pv_per_yr: A.degradation.pv_per_yr }) : 1;
    let replaced = false;
    if (battery1 && degOn) {
      soh = degradeBattery({ soh_prev: soh, fec_year: fecPrev, calendar_per_yr: A.degradation.bess_calendar_per_yr,
        cycle_per_fec: A.degradation.bess_cycle_per_fec }).soh;
      if (soh < A.degradation.bess_replace_soh) { soh = 1; replaced = true; }
    }
    if (fast) {
      const s1 = yearly[0].bill_savings_usd;
      const scale = D.pv.kwdc > 0 ? pvf : 1;
      yearly.push({
        ...yearRow(y, pvf, battery1 ? soh : 1, replaced, d1, bill1),
        pv_kwh: d1.annual.pv_kwh * pvf, bill_after_usd: billBefore.total_usd - s1 * scale, bill_savings_usd: s1 * scale,
      });
    } else {
      const pvY = pvHourly({ ...pvArgs, degradation_factor: pvf });
      const batY = battery1 ? batteryParamsFor(bess, soh) : null;
      const dY = runDispatch(dispatchArgs(pvY.ac_kw, batY, LATER_YEAR_PEAK_TOL_KW)); // starts at that year's e_max_kwh
      const billY = computeBill({ tariff, calendar, rate_index, import_kw: dY.hourly.grid_import_kw, export_kw: dY.hourly.grid_export_kw });
      yearly.push(yearRow(y, pvf, battery1 ? soh : 1, replaced, dY, billY));
      fecPrev = dY.annual.bess_fec;
    }
  }

  // 9. Capex, ITC, finance.
  const sizes = {
    pv_kwdc: D.pv.kwdc, pv_kwac: pv1.inverter_kwac, bess_kwh_usable: battery1 ? bess.kwh_usable : 0,
    bess_kw: battery1 ? bess.kw : 0, genset_new_kw: gen.source === 'new' ? gen.rated_kw : 0,
  };
  const capex_lines = buildCapexLines({ design: D, capex: A.capex, sizes });
  warnings.push(...checkCapexGuards({ capex: A.capex, bess_kwh_usable: sizes.bess_kwh_usable }));
  const itc = computeItc({ capex_lines, itc: A.itc, pv_kwac: pv1.inverter_kwac, bess_kw: sizes.bess_kw,
    elective_pay: A.tax_status === 'tax_exempt' }); // Elena relay: tax-exempt owners claim via elective pay (§6417)
  warnings.push(...itc.warnings);
  let unservedAvoided = 0;
  if (A.resilience_value && A.resilience_value.enabled && !lazy) {
    // Baseline resilience: existing genset only (no PV/BESS). Assumes one design-duration outage per year (open item).
    const gb = site.existing_genset && site.existing_genset.rated_kw > 0
      ? gensetParamsFor({ ...gen, dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false }, site.existing_genset.rated_kw, site.existing_genset.tank_gal, rsv)
      : null;
    const fuel0 = new Float64Array(N);
    if (gb) fuel0.fill(gb.tank_gal);
    const ob = simulateOutages({ pv_ac_kw: zero, critical_kw: crit.critical_kw, e_start_kwh: zero, fuel_start_gal: fuel0,
      battery: null, genset: gb, strategy: dispatchCfg.islanded_strategy, duration_h, max_duration_h: duration_h,
      spinning_reserve_fraction: rsv });
    unservedAvoided = Math.max(0, ob.unserved_critical_kwh_mean - out.unserved_critical_kwh_mean);
  }
  const fin = runFinance({
    horizon_years: N_years, discount_rate: A.discount_rate, tax_rate: A.tax_rate, escalation: A.escalation, capex_lines, itc,
    macrs: A.macrs, om: A.om, replacements: A.replacements, yearly, resilience_value: A.resilience_value,
    unserved_avoided_kwh_per_yr: unservedAvoided, fuel: A.fuel, genset_fuel: gen.fuel, sizes: { pv_kwac: pv1.inverter_kwac },
    tax_status: A.tax_status ?? null, // Sam/Jonah relay: explicit owner tax status (Ruth F-4); null -> inferred by finance.js
    analysis_year: analysisYear(A), // Ruth F-7 (Ben): BENCHMARK_STALE; from assumptions, never the clock
  });
  warnings.push(...(fin.warnings || []));

  // 10. Emissions (year 1).
  const loadS = loadStats(load);
  const critS = loadStats(crit.critical_kw);
  const emissions = computeEmissions({
    egrid: EGRID2023, subregion: site.location.egrid_subregion, import_kwh_before: sumArr(baselineImport), import_kwh_after: d1.annual.import_kwh,
    export_kwh: d1.annual.export_kwh, genset_fuel_gal: d1.annual.genset_fuel_gal, diesel_kg_co2_per_gal: A.emissions.diesel_kg_co2_per_gal,
    // Ruth F-5: baseline (do-nothing) test-run fuel of an existing genset; emissions.js nets onsite after - before.
    genset_fuel_gal_before: fuelBefore,
  });
  warnings.push(...emissionsWarnings(emissions));

  // 11. Assemble.
  const monthly = [];
  for (let m = 0; m < 12; m++) {
    const b0 = billBefore.months[m], b1 = bill1.months[m];
    monthly.push({
      month: m + 1, load_kwh: monthSum(load, calendar, m), pv_kwh: monthSum(pv1.ac_kw, calendar, m),
      import_kwh: monthSum(d1.hourly.grid_import_kw, calendar, m), export_kwh: monthSum(d1.hourly.grid_export_kw, calendar, m),
      peak_kw_before: monthMax(load, calendar, m), peak_kw_after: monthMax(d1.hourly.grid_import_kw, calendar, m),
      target_kw: d1.target_kw[m], bill_before_usd: b0.total_usd, bill_after_usd: b1.total_usd,
      demand_savings_usd: (b0.facility_demand_usd + b0.on_peak_demand_usd) - (b1.facility_demand_usd + b1.on_peak_demand_usd),
    });
  }
  const annual = {
    load_kwh: loadS.annual_kwh, critical_kwh: critS.annual_kwh, peak_kw: loadS.peak_kw, pv_kwh: d1.annual.pv_kwh,
    pv_clipped_kwh: pv1.clipped_kwh, curtailed_kwh: d1.annual.curtailed_kwh, import_kwh: d1.annual.import_kwh,
    export_kwh: d1.annual.export_kwh, bess_discharge_kwh: d1.annual.bess_discharge_kwh, bess_fec: d1.annual.bess_fec,
    genset_kwh: d1.annual.genset_kwh, genset_fuel_gal: d1.annual.genset_fuel_gal, genset_hours: d1.annual.genset_hours,
    bill_before_usd: billBefore.total_usd, bill_after_usd: bill1.total_usd, bill_savings_usd: billBefore.total_usd - bill1.total_usd,
    energy_savings_usd: billBefore.energy_usd - bill1.energy_usd, demand_savings_usd: billBefore.demand_usd - bill1.demand_usd,
    export_credit_usd: bill1.export_credit_usd,
  };
  const hourly = include_hourly ? {
    load_kw: load, critical_kw: crit.critical_kw, pv_ac_kw: d1.hourly.pv_ac_kw, pv_used_kw: d1.hourly.pv_used_kw,
    bess_charge_kw: d1.hourly.bess_charge_kw, bess_discharge_kw: d1.hourly.bess_discharge_kw, bess_aux_kw: d1.hourly.bess_aux_kw,
    soc: d1.hourly.soc, genset_kw: d1.hourly.genset_kw, grid_import_kw: d1.hourly.grid_import_kw,
    grid_export_kw: d1.hourly.grid_export_kw, curtail_kw: d1.hourly.curtail_kw, net_load_kw: d1.hourly.net_load_kw,
  } : null;
  const outage = {
    duration_h, starts_evaluated: out.starts_evaluated, fraction_survived: out.fraction_survived,
    worst_start_hour: out.worst_start_hour, worst_survived_h: out.worst_survived_h, survival_by_duration: out.survival_by_duration,
    unserved_critical_kwh_mean: out.unserved_critical_kwh_mean, unserved_critical_kwh_worst: out.unserved_critical_kwh_worst,
    unserved_critical_hours_mean: out.unserved_critical_hours_mean, fuel_used_gal_mean: out.fuel_used_gal_mean,
    fuel_used_gal_max: out.fuel_used_gal_max,
    goal: { duration_h, min_fraction_survived: site.resilience_goal.min_fraction_survived,
      pass: goalPass },
    grid_forming: out.grid_forming !== false,
    fraction_survived_without_genset: survivedWithoutGenset,
    genset_dependent: gensetDependent,
  };
  const finance = withoutWarnings(fin);
  finance.itc = withoutWarnings(fin.itc || {});

  const result = {
    schema_version: SCHEMA_VERSIONS.result, ok: true, engine_version: ENGINE_VERSION,
    site: { id: site.id, name: site.name, synthetic: site.synthetic === true, load_tier: tier.tier,
      egrid_subregion: site.location.egrid_subregion, year: calendar.year },
    design: D,
    labels: {
      load_tier: tier.tier, screening: tier.screening, pv_source_label: pv1.source_label,
      load_source_label: loadSourceLabel(site.load.source_label),
      demand_savings_basis: 'upper bound (perfect foresight)', survival_caveat_key: 'tmy_deterministic_no_genset_failures',
      // V2-15 copy contract: when > 0 the proposal states the reserve held in islanded hours (user assumption, V).
      spinning_reserve_fraction: rsv,
    },
    hourly, monthly, annual, outage,
    yearly: yearly.map((r) => ({
      year: r.year, pv_degradation_factor: r.pv_degradation_factor, bess_soh: r.bess_soh, bess_replaced: r.bess_replaced,
      pv_kwh: r.pv_kwh, bess_fec: r.bess_fec, bill_before_usd: r.bill_before_usd, bill_after_usd: r.bill_after_usd,
      bill_savings_usd: r.bill_savings_usd, genset_fuel_gal: r.genset_fuel_gal,
    })),
    emissions, finance, sizing: null,
    warnings,
    provenance,
  };
  if (lazy) return { result: toPlain(result, ''), outage: computeOutage };
  return toPlain(result, '');
}

/**
 * Sizing screen (internal to sizing.js): fast-mode composition whose NPV and capex are identical to
 * runAnalysis(..., { fast: true }), with the outage simulation deferred to survival() (finance.npv_usd never depends
 * on the outage result: resilience value is a separate line, REQ-ECO-06 AC3).
 */
export function screenCandidate(site, design, assumptions) {
  const v = validateAll(site, design, assumptions);
  if (!v.ok) return { ok: false, errors: v.errors };
  try {
    const { result, outage } = compose(site, design, assumptions, { fast: true, include_hourly: false, _lazy_outage: true });
    const goal = site.resilience_goal.min_fraction_survived;
    return {
      ok: true, capex_usd: result.finance.capex_total_usd, npv_usd: result.finance.npv_usd,
      survival: () => {
        const o = outage();
        return { fraction_survived: o.fraction_survived, meets_goal: o.fraction_survived >= goal };
      },
    };
  } catch (err) {
    if (err instanceof EngineError) return { ok: false, errors: [{ code: 'ENGINE_' + err.code, path: err.path || '', message: err.message }] };
    throw err;
  }
}
