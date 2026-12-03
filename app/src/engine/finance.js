// finance.js: capex lines, nominal cash flows, MACRS tax shield, NPV / IRR / payback / LCOE,
// replacements, fuel and the separate resilience-value line.
// Owner: economics-finance-analyst (Ben). Contract: app/docs/adr/0002-contracts.md §3.10, Result.finance §4.
// Requirements: REQ-ECO-01, REQ-ECO-05, REQ-ECO-06, REQ-NEG-08, REQ-NEG-10.
// Sources: docs/07 §7.1–7.3, §7.6; docs/04 §4.1, §4.3, §4.4; [S16 H] [S54 H] [S17 H] [S50 M] [S30 M] [S18 M] [S22 H].
// Fix round v1 (wave-4 review): Ruth F-6 (BESS replacement = modules share × price path + straight-line salvage),
// F-7 (BENCHMARK_STALE from assumptions.analysis_year), F-8 (payback null without outlay), F-9 (LCOE genset delta ≥ 0);
// Grace F-02 (fire/detection line for outdoor BESS), F-10 (isolation device / transfer switch line), F-13 (fire
// fraction source 'user', V); Zed F9 (PV installed-price floor warning). Every new default is in FINANCE_MODULE_DEFAULTS
// and echoed in Result.finance.assumptions.
//
// Pure and deterministic (ADR §0.4): no Date, no Math.random, no I/O, no Intl, never rounds.
// Discount factors and escalators are built by repeated multiplication/division (no Math.pow).
//
// ─── Conventions (one nominal convention, docs/07 §7.3 and §7.6 last row) ────────────────────────
// * Cash-flow index t = 0 is the construction year (capex). Project years are t = 1..N.
// * Every year-1 price (bill savings at year-1 rates, O&M, fuel, replacement unit costs) is escalated
//   to nominal year-t dollars by (1 + e)^(t − 1). The discount rate is nominal.
// * Signs: costs negative, benefits positive (Result.finance.cashflows).
// * ITC is received in year 1 (docs/07 §7.3 "ITC in year 1").
// * MACRS by property class (v3.1): the ITC lines (solar and storage energy property) on 5-year MACRS [S30 M]; the
//   other lines (genset, controls, isolation device, interconnection) on assumptions.macrs.non_energy_class_years
//   (5 | 7 | 15, default 7, 'user', V: confirm the asset class with a tax adviser). Half-year convention, IRS Pub. 946
//   Table A-1. Basis = line cost; the 0.5 × ITC reduction [S30 M] applies to the energy class only. Bonus off by default.
//
// ─── Tax treatment (v1 decision; NOT tax advice, confirm with a qualified tax advisor) ─────────────
// * tax_status 'taxable' (tax_rate > 0): after-tax cash flow. tax_benefit_usd in year t is
//       tax_rate × (MACRS deduction_t − (bill_savings_t − om_t − fuel_t − replacement_t))
//   i.e. the depreciation shield minus the income tax on the net operating benefit. Replacements are
//   treated as deductible in the year incurred (simplification). Assumes the owner has enough other
//   tax liability to use losses and the ITC in the year they arise (full tax appetite).
//   tax_basis = 'depreciation_shield_only' reproduces the literal docs/07 §7.3 list (shield only, savings
//   untaxed); it overstates NPV for a taxable owner and is offered only for cross-checks.
// * tax_status 'tax_exempt' (default when tax_rate = 0: clinics, schools, water utilities are often
//   501(c)(3) or governmental): no income tax and no depreciation shield. The ITC amount from
//   incentives.js is treated as an elective (direct) payment under 26 U.S.C. §6417, received in year 1.
//   Elective pay can be reduced or denied for projects that miss the domestic-content requirement
//   (IRS elective-pay FAQ); incentives.js does not model that haircut in v1, so a 'warn' is emitted.
//
// ─── Resilience value ─────────────────────────────────────────────────────────────────────────────
// Avoided unserved critical kWh × user $/kWh [S22 H], held flat in nominal terms (conservative), discounted
// separately and NEVER added to npv_usd or cashflows (REQ-ECO-06 AC3, docs/07 §7.6).

import { EngineError } from './errors.js';

/** 5-year MACRS, half-year convention (IRS Pub. 946 Table A-1; [S30 M]). Sums to 1. */
export const MACRS_5YR_HY = Object.freeze([0.20, 0.32, 0.192, 0.1152, 0.1152, 0.0576]);
/** 7-year MACRS, half-year convention (IRS Pub. 946 Table A-1, 200 % DB). Sums to 1. */
export const MACRS_7YR_HY = Object.freeze([0.1429, 0.2449, 0.1749, 0.1249, 0.0893, 0.0892, 0.0893, 0.0446]);
/** 15-year MACRS, half-year convention (IRS Pub. 946 Table A-1, 150 % DB). Sums to 1. */
export const MACRS_15YR_HY = Object.freeze([0.05, 0.095, 0.0855, 0.077, 0.0693, 0.0623, 0.059, 0.059, 0.0591, 0.059, 0.0591, 0.059, 0.0591, 0.059, 0.0591, 0.0295]);
/** Recovery period (years) → half-year table. The only classes the engine accepts. */
export const MACRS_HY_TABLES = Object.freeze({ 5: MACRS_5YR_HY, 7: MACRS_7YR_HY, 15: MACRS_15YR_HY });

/** Capex line ids in their fixed output order (ADR §3.10). 'interconnection' appended in v3.1 (utility-side costs). */
export const CAPEX_LINE_ORDER = Object.freeze(['pv', 'pv_carport_adder', 'bess', 'bess_fire', 'genset', 'isolation_device', 'controls', 'interconnection']);

/** Lines treated as energy property when a line carries no itc_tech field (hand-built test lines). */
const ENERGY_LINE_IDS = Object.freeze(['pv', 'pv_carport_adder', 'bess', 'bess_fire']);

/**
 * Provenance for each benchmark when the caller passes plain numbers (index.js unwraps Quantities).
 * A Quantity passed in its place, or `capex_sources`, overrides these. Benchmark years only apply to
 * S## sources; 'user'/'quote' lines carry benchmark_year null.
 */
export const CAPEX_BENCHMARK_PROVENANCE = Object.freeze({
  pv: Object.freeze({ source: 'S16', benchmark_year: 2024, label: 'PV array, roof (installed)' }), // ATB 2024 [S16 H]/[S54 H]; docs/07 says M
  pv_carport_adder: Object.freeze({ source: 'user', benchmark_year: null, label: 'PV carport structure adder' }), // docs/07 "structural premium", M, no S##
  bess: Object.freeze({ source: 'S16', benchmark_year: 2024, label: 'Battery storage (installed, usable kWh)' }), // ATB 2024 [S16 H]
  // Grace F-13: the 3–8 % range in docs/07 §7.1 is status V and [S08] (NFPA 855) drives the requirement, not the number,
  // so the fraction is a 'user' (V) assumption. Grace F-02 / docs/04 §4.4(c): the line exists for outdoor siting too.
  bess_fire: Object.freeze({ source: 'user', benchmark_year: null, label: 'BESS fire protection, detection and siting' }),
  genset: Object.freeze({ source: 'user', benchmark_year: null, label: 'New generator incl. ATS' }), // docs/07 M, no S##
  // Grace F-10: utility isolation device (point-of-interconnection breaker / transfer switch) for islanding.
  isolation_device: Object.freeze({ source: 'user', benchmark_year: null, label: 'Utility isolation device / transfer switch' }),
  controls: Object.freeze({ source: 'S50', benchmark_year: 2018, label: 'Microgrid controller, switchgear, protection, engineering' }), // [S50 M]
  // v3.1: utility-side interconnection / distribution upgrades paid by the customer (utility's estimate). Not ITC basis (V).
  interconnection: Object.freeze({ source: 'user', benchmark_year: null, label: 'Utility interconnection / upgrade costs' }),
});

/** Finance-module parameters that are not (yet) in defaults.js. Each is {value, unit, source}. */
export const FINANCE_MODULE_DEFAULTS = Object.freeze({
  // Ruth F-6. Replacement = modules, racks, labour and disposal; PCS, BOS, interconnection and soft costs are reused.
  bess_replacement_cost_fraction: Object.freeze({ value: 0.7, unit: 'fraction', source: 'user', note: 'V: modules-and-racks share of the year-0 BESS installed line (incl. labour, disposal); PCS/BOS/interconnection/soft costs reused. No S## gives this split; replace with a vendor augmentation/replacement quote.' }),
  // docs/04 §4.3: replace "at the then-projected $/kWh". Real decline relative to the O&M escalator; conservative vs the
  // pack trend in [S17 H] (stationary packs −45 % y/y in 2025, a one-year figure, not a path).
  bess_replacement_price_decline_per_yr: Object.freeze({ value: 0.02, unit: 'fraction/yr', source: 'user', note: 'V: replacement unit price = year-0 price × (1 + e_om)^(t−1) × (1 − d)^(t−1). Direction from [S17 H] (packs falling) and docs/04 §4.3; the 2 %/yr rate is an unsourced, conservative placeholder.' }),
  bess_salvage: Object.freeze({ value: 'straight_line', unit: 'enum', source: 'user', note: 'V: the last BESS replacement inside the horizon earns a residual credit in year N = its nominal cost × unused share of its expected life (life = service years of the battery it replaced). Original equipment earns no residual (conservative). straight_line | none' }),
  // Grace F-02: outdoor enclosures usually carry integrated detection/suppression in the vendor price; this covers
  // spacing, detection tie-in, fire-department access and hazard-mitigation analysis. Low end of docs/07 §7.1 3–8 % (V).
  bess_fire_fraction_outdoor: Object.freeze({ value: 0.03, unit: 'fraction', source: 'user', note: 'V: low end of the docs/07 §7.1 3–8 % range (itself V). 0 means "scope in vendor quote" and raises BESS_FIRE_SCOPE_IN_QUOTE.' }),
  // Grace F-10: separate line so the device is visible. Default 0 incremental because the controls allowance
  // [S50 M] (docs/07 §7.1 "controller, switchgear, protection, engineering", $150k minimum) and the genset line
  // ("incl. ATS") already carry it; a quote replaces it.
  isolation_device_usd: Object.freeze({ value: 0, unit: 'USD', source: 'user', note: 'V: incremental lump sum, islanding designs only. 0 = assumed inside the controls/switchgear allowance [S50 M]; enter a quote for the POI isolation breaker / transfer switch.' }),
  // Zed F9: installed PV below this is almost certainly a module or equipment-only price, or a typo.
  pv_price_floor_usd_per_wdc: Object.freeze({ value: 1.0, unit: 'USD/Wdc', source: 'user', note: 'V: ~30 % below the docs/07 §7.1 low end ($1.40/Wdc, [S16]/[S54], M); warn only, the value is still used.' }),
  // Ruth F-7: docs/07 §7.1 "Benchmarks older than ~18 months are likely high for BESS and should carry a warning".
  benchmark_stale_age_years: Object.freeze({ value: 2, unit: 'yr', source: 'user', note: 'V: warn when benchmark_year ≤ analysis_year − 2 (docs/07 §7.1 trend note, ~18 months).' }),
  tax_basis: Object.freeze({ value: 'after_tax', unit: 'enum', source: 'user', note: 'after_tax | depreciation_shield_only' }),
  bonus_fraction: Object.freeze({ value: 1.0, unit: 'fraction', source: 'S30', note: 'Only when macrs.bonus_enabled; OBBBA bonus rules unverified (OI-5)' }),
  // v3.1: MACRS by property class (tax-basis-note.md, "separate item").
  macrs_energy_class_years: Object.freeze({ value: 5, unit: 'yr', source: 'S30', note: 'Solar and storage energy property (the ITC lines): 5-year MACRS, 26 U.S.C. §168(e)(3)(B)(vi) [S30 M]; half-year table IRS Pub. 946 Table A-1.' }),
  macrs_non_energy_class_years: Object.freeze({ value: 7, unit: 'yr', source: 'user', note: 'V: confirm asset class with a tax adviser. Genset, controls/switchgear, isolation device and interconnection; allowed 5 | 7 | 15 (IRS Pub. 946 Table A-1, half-year).' }),
  // v3.1: utility-side interconnection line. 48E "qualified interconnection property" (≤ 5 MW AC) is NOT modelled (V).
  interconnection_usd: Object.freeze({ value: 0, unit: 'USD', source: 'user', note: "V: utility-side interconnection / upgrade costs; enter the utility's estimate. Excluded from the ITC basis (48E qualified interconnection property for ≤ 5 MW AC is unverified here) and depreciated in the non-energy MACRS class (V; tax adviser to confirm)." }),
});

const PACK_PRICE_GUARD_USD_PER_KWH = 200;
const MIN_ANALYSIS_YEAR = 2000;
const MAX_ANALYSIS_YEAR = 2100; // REQ-NEG-10; requirements A-6 (V)
const IRR_LO = -0.99;
const IRR_HI_START = 1;
const IRR_HI_MAX = 1e6;
const IRR_ITER = 300;

// ─── small helpers ───────────────────────────────────────────────────────────────────────────────

function w(code, severity, message, result_key) {
  const o = { code, severity, module: 'finance', message };
  if (result_key) o.result_key = result_key;
  return o;
}

function isQuantityLike(x) {
  return x !== null && typeof x === 'object' && 'value' in x && 'source' in x;
}

function num(x, path, { min = -Infinity, allowNull = false } = {}) {
  const v = isQuantityLike(x) ? x.value : x;
  if (v === null || v === undefined) {
    if (allowNull) return null;
    throw new EngineError('MISSING', path, `finance: ${path} is required`);
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new EngineError('NON_FINITE', path, `finance: ${path} must be a finite number`, { value: v });
  }
  if (v < min) throw new EngineError('OUT_OF_RANGE', path, `finance: ${path} must be ≥ ${min}`, { value: v });
  return v;
}

function optNum(x, fallback) {
  const v = isQuantityLike(x) ? x.value : x;
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function srcOf(x, fallback) {
  return isQuantityLike(x) && typeof x.source === 'string' ? x.source : fallback;
}

function assertFlows(flows) {
  if (!Array.isArray(flows) && !(flows instanceof Float64Array)) {
    throw new EngineError('TYPE', 'flows', 'finance: flows must be an array');
  }
  for (let i = 0; i < flows.length; i++) {
    if (typeof flows[i] !== 'number' || !Number.isFinite(flows[i])) {
      throw new EngineError('NON_FINITE', `flows[${i}]`, 'finance: cash flows must be finite numbers');
    }
  }
}

// ─── metrics ─────────────────────────────────────────────────────────────────────────────────────

/** NPV = Σ_t flows[t] / (1 + rate)^t, t = 0 … N. Discount factor built iteratively. rate > −1. */
export function npv(rate, flows) {
  assertFlows(flows);
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= -1) {
    throw new EngineError('OUT_OF_RANGE', 'rate', 'finance: discount rate must be > −1', { value: rate });
  }
  const g = 1 + rate;
  let df = 1;
  let s = 0;
  for (let t = 0; t < flows.length; t++) {
    s += flows[t] * df;
    df /= g;
  }
  return s;
}

function hasSignChange(flows) {
  let pos = false;
  let neg = false;
  for (let i = 0; i < flows.length; i++) {
    if (flows[i] > 0) pos = true;
    else if (flows[i] < 0) neg = true;
  }
  return pos && neg;
}

function bisect(flows, lo, hi) {
  let fLo = npv(lo, flows);
  for (let i = 0; i < IRR_ITER; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid, flows);
    if (fMid === 0) return mid;
    if ((fLo < 0) === (fMid < 0)) {
      lo = mid;
      fLo = fMid;
    } else {
      hi = mid;
    }
    if (hi - lo <= 1e-14 * Math.max(1, Math.abs(mid))) break;
  }
  return (lo + hi) / 2;
}

/**
 * IRR by bisection (REQ-ECO-06 AC2). Returns null when the flows have no sign change, or when no bracket
 * with an NPV sign change exists in (−0.99, 1e6]. With several roots (non-conventional flows) it returns
 * the root of the bracket found first when scanning outward from 0 (upward first), deterministically.
 */
export function irr(flows) {
  assertFlows(flows);
  if (!hasSignChange(flows)) return null;
  const f0 = npv(0, flows);
  if (f0 === 0) return 0;
  // Upward scan: 0 → 1, doubling the upper end up to 1e6.
  let lo = 0;
  let fLo = f0;
  let hi = IRR_HI_START;
  while (hi <= IRR_HI_MAX) {
    const fHi = npv(hi, flows);
    if (fHi === 0) return hi;
    if ((fLo < 0) !== (fHi < 0)) return bisect(flows, lo, hi);
    lo = hi;
    fLo = fHi;
    hi *= 2;
  }
  // Downward scan: 0 → −0.99 in fixed steps.
  const steps = [-0.1, -0.2, -0.3, -0.4, -0.5, -0.6, -0.7, -0.8, -0.9, IRR_LO];
  let up = 0;
  let fUp = f0;
  for (let i = 0; i < steps.length; i++) {
    const r = steps[i];
    const fr = npv(r, flows);
    if (fr === 0) return r;
    if ((fUp < 0) !== (fr < 0)) return bisect(flows, r, up);
    up = r;
    fUp = fr;
  }
  return null;
}

function paybackFrom(values) {
  // First year in which the cumulative sum turns ≥ 0 AFTER having been negative, linearly interpolated within that
  // year. No negative cumulative at all (no outlay) ⇒ null: payback is undefined, not 0 (Ruth F-8).
  let cum = 0;
  let wasNeg = false;
  for (let t = 0; t < values.length; t++) {
    const prev = cum;
    cum += values[t];
    if (cum < 0) wasNeg = true;
    else if (wasNeg) return t - 1 + -prev / values[t];
  }
  return null;
}

/** True when the cumulative cash flow is never negative (no net outlay at any point). */
export function hasNoOutlay(flows) {
  let cum = 0;
  for (let t = 0; t < flows.length; t++) {
    cum += flows[t];
    if (cum < 0) return false;
  }
  return true;
}

/** Simple payback in fractional years; null = never within the horizon, or no outlay (see hasNoOutlay). */
export function simplePayback(flows) {
  assertFlows(flows);
  if (flows.length === 0) return null;
  return paybackFrom(Array.from(flows));
}

/** Discounted payback in fractional years at `rate`; null = never within the horizon. */
export function discountedPayback(rate, flows) {
  assertFlows(flows);
  if (flows.length === 0) return null;
  const g = 1 + rate;
  let df = 1;
  const d = new Array(flows.length);
  for (let t = 0; t < flows.length; t++) {
    d[t] = flows[t] * df;
    df /= g;
  }
  return paybackFrom(d);
}

// ─── capex ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Itemised installed-cost lines (REQ-ECO-01). Never uses a pack price: the BESS unit cost is the installed
 * $/kWh usable benchmark [S16 H]; a value < $200/kWh is flagged by checkCapexGuards (REQ-NEG-10).
 * All lines in CAPEX_LINE_ORDER are always returned, in CAPEX_LINE_ORDER; inactive lines have qty 0 and cost 0.
 * `capex` values may be plain numbers or Quantities; `capex_sources` optionally maps a line id → source.
 */
export function buildCapexLines({ design, capex, sizes, capex_sources = null }) {
  if (!design || !capex || !sizes) throw new EngineError('MISSING', 'buildCapexLines', 'finance: design, capex and sizes are required');
  const pv_kwdc = num(sizes.pv_kwdc ?? 0, 'sizes.pv_kwdc', { min: 0 });
  const bess_kwh = num(sizes.bess_kwh_usable ?? 0, 'sizes.bess_kwh_usable', { min: 0 });
  const bess_kw = num(sizes.bess_kw ?? 0, 'sizes.bess_kw', { min: 0 });
  const genset_new_kw = num(sizes.genset_new_kw ?? 0, 'sizes.genset_new_kw', { min: 0 });

  const mount = design.pv && design.pv.mount === 'carport' ? 'carport' : 'roof';
  const siting = design.bess && design.bess.siting === 'indoor' ? 'indoor' : 'outdoor';
  const gensetSource = design.genset && design.genset.source ? design.genset.source : 'none';
  const gensetKw = design.genset ? optNum(design.genset.rated_kw, 0) : 0;
  const islanding = (bess_kw > 0 && bess_kwh > 0) || (gensetSource !== 'none' && gensetKw > 0);

  const prov = (id, raw) => {
    const base = CAPEX_BENCHMARK_PROVENANCE[id];
    let source = srcOf(raw, base.source);
    if (capex_sources && typeof capex_sources[id] === 'string') source = capex_sources[id];
    const benchmark_year = /^S\d\d$/.test(source) && source === base.source ? base.benchmark_year : null;
    return { source, benchmark_year };
  };

  const pvRate = num(capex.pv_roof_usd_per_wdc, 'assumptions.capex.pv_roof_usd_per_wdc', { min: 0 });
  const carportRate = num(capex.pv_carport_adder_usd_per_wdc, 'assumptions.capex.pv_carport_adder_usd_per_wdc', { min: 0 });
  const bessRate = num(capex.bess_usd_per_kwh, 'assumptions.capex.bess_usd_per_kwh', { min: 0 });
  const gensetRate = num(capex.genset_usd_per_kw, 'assumptions.capex.genset_usd_per_kw', { min: 0 });
  const ctrlFrac = num(capex.controls_fraction, 'assumptions.capex.controls_fraction', { min: 0 });
  const ctrlMin = num(capex.controls_min_usd, 'assumptions.capex.controls_min_usd', { min: 0 });
  const fireFracIndoor = num(capex.bess_fire_fraction, 'assumptions.capex.bess_fire_fraction', { min: 0 });
  const D = FINANCE_MODULE_DEFAULTS;
  const fireFracOutdoor = num(capex.bess_fire_fraction_outdoor ?? D.bess_fire_fraction_outdoor.value, 'assumptions.capex.bess_fire_fraction_outdoor', { min: 0 });
  const isoUsd = num(capex.isolation_device_usd ?? D.isolation_device_usd.value, 'assumptions.capex.isolation_device_usd', { min: 0 });
  const icUsd = num(capex.interconnection_usd ?? D.interconnection_usd.value, 'assumptions.capex.interconnection_usd', { min: 0 });
  const fireFrac = siting === 'indoor' ? fireFracIndoor : fireFracOutdoor;
  const fireRaw = siting === 'indoor' ? capex.bess_fire_fraction : capex.bess_fire_fraction_outdoor;

  const pvW = pv_kwdc * 1000;
  const pvCost = pvW * pvRate;
  const carportW = mount === 'carport' ? pvW : 0;
  const carportCost = carportW * carportRate;
  const bessCost = bess_kwh * bessRate;
  const fireQty = bessCost; // Grace F-02: indoor and outdoor (docs/04 §4.4(c))
  const fireCost = fireQty * fireFrac;
  const gensetCost = genset_new_kw * gensetRate;
  const derCost = pvCost + carportCost + bessCost + fireCost + gensetCost;
  // Controls: fraction of DER capex; the $150k floor applies only to a design that can island [S50 M].
  let ctrlCost = derCost * ctrlFrac;
  if (derCost > 0 && islanding && ctrlCost < ctrlMin) ctrlCost = ctrlMin;
  if (derCost === 0) ctrlCost = 0;
  // Isolation device: only a design that can island needs one (and only when there is DER capex).
  const isoQty = derCost > 0 && islanding ? 1 : 0;
  const isoCost = isoQty * isoUsd;
  // Interconnection (v3.1): any project with DER capex connects to the utility; not part of the controls base.
  const icQty = derCost > 0 ? 1 : 0;
  const icCost = icQty * icUsd;

  const L = CAPEX_BENCHMARK_PROVENANCE;
  const line = (id, qty, qty_unit, unit_cost, unit_cost_unit, cost_usd, raw, itc_tech) => {
    const p = prov(id, raw);
    return { id, label: L[id].label, qty, qty_unit, unit_cost, unit_cost_unit, cost_usd, source: p.source, benchmark_year: p.benchmark_year, itc_tech };
  };
  return [
    line('pv', pvW, 'Wdc', pvRate, 'USD/Wdc', pvCost, capex.pv_roof_usd_per_wdc, 'solar'),
    line('pv_carport_adder', carportW, 'Wdc', carportRate, 'USD/Wdc', carportCost, capex.pv_carport_adder_usd_per_wdc, 'solar'),
    line('bess', bess_kwh, 'kWh', bessRate, 'USD/kWh', bessCost, capex.bess_usd_per_kwh, 'storage'),
    { ...line('bess_fire', fireQty, 'USD', fireFrac, 'fraction', fireCost, fireRaw, 'storage'), siting },
    line('genset', genset_new_kw, 'kW', gensetRate, 'USD/kW', gensetCost, capex.genset_usd_per_kw, null),
    line('isolation_device', isoQty, 'ea', isoUsd, 'USD/ea', isoCost, capex.isolation_device_usd, null),
    line('controls', derCost, 'USD', ctrlFrac, 'fraction', ctrlCost, capex.controls_fraction, null),
    line('interconnection', icQty, 'ea', icUsd, 'USD/ea', icCost, capex.interconnection_usd, null),
  ];
}

/** Pack-vs-installed guard (REQ-ECO-01 AC2, REQ-NEG-10) and benchmark-age note (OI-3). */
export function checkCapexGuards({ capex, bess_kwh_usable = 0 }) {
  const out = [];
  const rate = optNum(capex && capex.bess_usd_per_kwh, null);
  if (bess_kwh_usable > 0 && rate !== null && rate < PACK_PRICE_GUARD_USD_PER_KWH) {
    out.push(w('BESS_PACK_PRICE', 'warn', `BESS cost ${rate} USD/kWh looks like a pack price, not installed cost (installed commercial BESS is typically several times the pack price; docs/04 §4.1).`, 'finance.capex_lines'));
  }
  return out;
}

function lineCost(lines, id) {
  for (let i = 0; i < lines.length; i++) if (lines[i].id === id) return lines[i];
  return null;
}

// ─── MACRS ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Depreciation deductions by cash-flow index 0..N (index 0 = 0) for one property class.
 * Bonus (off by default): bonus_fraction × basis in year 1, the remainder on the class's half-year table.
 * Deductions falling after year N are dropped (horizon shorter than the table).
 */
export function macrsSchedule({ basis_usd, horizon_years, bonus_enabled = false, bonus_fraction = 1, class_years = 5 }) {
  const table = MACRS_HY_TABLES[class_years];
  if (!table) throw new EngineError('OUT_OF_RANGE', 'assumptions.macrs.non_energy_class_years', 'finance: MACRS class must be 5, 7 or 15 years', { value: class_years });
  const out = new Array(horizon_years + 1).fill(0);
  const bonus = bonus_enabled ? basis_usd * bonus_fraction : 0;
  const rest = basis_usd - bonus;
  for (let k = 0; k < table.length; k++) {
    const y = k + 1;
    if (y > horizon_years) break;
    out[y] = rest * table[k] + (y === 1 ? bonus : 0);
  }
  return out;
}

/** True when a capex line is solar or storage energy property (5-year class, carries the ITC basis reduction). */
export function isEnergyPropertyLine(l) {
  if (!l) return false;
  if (l.itc_tech === 'solar' || l.itc_tech === 'storage') return true;
  return l.itc_tech === undefined && ENERGY_LINE_IDS.includes(l.id);
}

/** Resolve assumptions.macrs.non_energy_class_years (number or Quantity) → { value, source }; throws if not 5/7/15. */
export function resolveNonEnergyClass(macrs) {
  const D = FINANCE_MODULE_DEFAULTS.macrs_non_energy_class_years;
  const raw = macrs ? macrs.non_energy_class_years : undefined;
  if (raw === undefined || raw === null) return { value: D.value, source: D.source };
  const v = isQuantityLike(raw) ? raw.value : raw;
  if (typeof v !== 'number' || !MACRS_HY_TABLES[v]) {
    throw new EngineError('OUT_OF_RANGE', 'assumptions.macrs.non_energy_class_years', 'finance: non_energy_class_years must be 5, 7 or 15', { value: v });
  }
  return { value: v, source: srcOf(raw, 'user') };
}

/**
 * MACRS by property class (v3.1). `amounts[i]` is the cost (runFinance) or price (financeAtPrice) of `lines[i]`, summed
 * in line order. Energy basis = Σ energy lines − 0.5 × ITC [S30 M]; non-energy basis = Σ other lines (no ITC reduction).
 * When both classes share one recovery period the schedule is computed once on the total basis
 * (total − 0.5 × ITC), which reproduces the single-class v3 numbers bit for bit.
 * Returns { total_basis_usd, schedule (index 0..N), classes: [{class, years, source, basis_usd, schedule}] }.
 */
export function macrsByClass({ lines, amounts, total_usd, itc_usd, horizon_years, bonus_enabled, bonus_fraction, non_energy }) {
  const E = FINANCE_MODULE_DEFAULTS.macrs_energy_class_years;
  let eSum = 0;
  let nSum = 0;
  for (let i = 0; i < lines.length; i++) {
    if (isEnergyPropertyLine(lines[i])) eSum += amounts[i];
    else nSum += amounts[i];
  }
  const total = total_usd - 0.5 * itc_usd;
  let eBasis = eSum - 0.5 * itc_usd;
  let nBasis = nSum;
  // Guard (hand-built inputs only): an ITC larger than twice the energy lines moves the excess reduction to non-energy.
  if (eBasis < 0) {
    eBasis = 0;
    nBasis = total;
  }
  const opt = { horizon_years, bonus_enabled, bonus_fraction };
  const eSched = macrsSchedule({ ...opt, basis_usd: eBasis, class_years: E.value });
  const nSched = macrsSchedule({ ...opt, basis_usd: nBasis, class_years: non_energy.value });
  let schedule;
  if (non_energy.value === E.value) {
    schedule = macrsSchedule({ ...opt, basis_usd: total, class_years: E.value });
  } else {
    schedule = new Array(horizon_years + 1);
    for (let t = 0; t <= horizon_years; t++) schedule[t] = eSched[t] + nSched[t];
  }
  return {
    total_basis_usd: total,
    schedule,
    classes: [
      { class: 'energy', years: E.value, source: E.source, basis_usd: eBasis, schedule: eSched, bonus_fraction: bonus_enabled ? bonus_fraction : 0 },
      { class: 'non_energy', years: non_energy.value, source: non_energy.source, basis_usd: nBasis, schedule: nSched, bonus_fraction: bonus_enabled ? bonus_fraction : 0 },
    ],
  };
}

// ─── replacements ────────────────────────────────────────────────────────────────────────────────

/** Inverter replacement years: every `inverter_year` (13, 26, …) within 1..N. */
export function inverterReplacementYears(inverter_year, horizon_years) {
  const out = [];
  if (!(inverter_year >= 1)) return out;
  const step = Math.floor(inverter_year);
  for (let y = step; y <= horizon_years; y += step) out.push(y);
  return out;
}

// ─── main ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Nominal 25-year (default) project cash flow and metrics (REQ-ECO-01, -05, -06). Returns Result.finance
 * plus `warnings` (index.js strips it into Result.warnings).
 *
 * Contract params (ADR §3.10, plain numbers):
 *   horizon_years, discount_rate, tax_rate, escalation {electricity, om, fuel}, capex_lines, itc (computeItc
 *   output or null), macrs {bonus_enabled}, om {pv_usd_per_kwdc_yr, bess_fraction_capex_yr, genset_usd_per_kw_yr,
 *   genset_usd_per_kwh}, replacements {inverter_year, inverter_usd_per_wac}, yearly (Yearly[], length N),
 *   resilience_value {enabled, usd_per_kwh_unserved}, unserved_avoided_kwh_per_yr.
 * Finance-local optional params (ADR §0 "add inside your own module"; see report):
 *   fuel {diesel_usd_per_gal, natural_gas_usd_per_gal_equiv}, genset_fuel 'diesel'|'natural_gas',
 *   sizes {pv_kwac}, tax_status 'taxable'|'tax_exempt' (assumptions.tax_status; null ⇒ inferred from tax_rate),
 *   tax_basis, analysis_year (assumptions.analysis_year; integer, used for BENCHMARK_STALE; never the system clock),
 *   replacements {bess_cost_fraction, bess_price_decline_per_yr, bess_salvage 'straight_line'|'none'},
 *   macrs.bonus_fraction. Missing finance-local values fall back to FINANCE_MODULE_DEFAULTS and are echoed in
 *   Result.finance.assumptions with their source.
 * Salvage (taxable owner): replacements are deducted when incurred, so the residual credit is taxed as income.
 * Augmentation is not modelled in v1 (storage-generation-modeler): BESS replacement years come from
 *   index.js, which runs degradeBattery per year, resets SOH to 1 on trigger and flags yearly[t].bess_replaced.
 * Yearly fields read: year, bill_savings_usd (year-1 rates, degradation-adjusted by re-dispatch), bess_replaced,
 *   genset_fuel_gal, and optionally genset_fuel_gal_before, genset_kwh, genset_kwh_before,
 *   delivered_kwh, pv_kwh, curtailed_kwh.
 */
export function runFinance(params) {
  const {
    horizon_years, discount_rate, tax_rate, escalation, capex_lines, itc, macrs, om, replacements, yearly,
    resilience_value, unserved_avoided_kwh_per_yr,
    fuel = null, genset_fuel = 'diesel', sizes = null, tax_status = null, tax_basis = 'after_tax',
    analysis_year = null,
  } = params || {};
  const warnings = [];
  const MD = FINANCE_MODULE_DEFAULTS;

  const N = num(horizon_years, 'assumptions.horizon_years', { min: 1 });
  if (Math.floor(N) !== N) throw new EngineError('TYPE', 'assumptions.horizon_years', 'finance: horizon_years must be an integer');
  const r = num(discount_rate, 'assumptions.discount_rate');
  if (r <= -1) throw new EngineError('OUT_OF_RANGE', 'assumptions.discount_rate', 'finance: discount rate must be > −1');
  const tRate = num(tax_rate ?? 0, 'assumptions.tax_rate', { min: 0 });
  const eElec = num(escalation && escalation.electricity, 'assumptions.escalation.electricity');
  const eOm = num(escalation && escalation.om, 'assumptions.escalation.om');
  const eFuel = num(escalation && escalation.fuel, 'assumptions.escalation.fuel');
  if (!Array.isArray(capex_lines)) throw new EngineError('TYPE', 'finance.capex_lines', 'finance: capex_lines must be an array');
  if (!Array.isArray(yearly) || yearly.length !== N) {
    throw new EngineError('LENGTH', 'yearly', `finance: yearly must have horizon_years (${N}) entries`, { length: yearly ? yearly.length : null });
  }
  if (tax_basis !== 'after_tax' && tax_basis !== 'depreciation_shield_only') {
    throw new EngineError('TYPE', 'tax_basis', "finance: tax_basis must be 'after_tax' or 'depreciation_shield_only'");
  }
  const taxStatusIn = isQuantityLike(tax_status) ? tax_status.value : tax_status;
  if (taxStatusIn !== null && taxStatusIn !== undefined && taxStatusIn !== 'taxable' && taxStatusIn !== 'tax_exempt') {
    throw new EngineError('TYPE', 'assumptions.tax_status', "finance: tax_status must be 'taxable' or 'tax_exempt'");
  }
  const aYear = num(analysis_year, 'assumptions.analysis_year', { allowNull: true });
  if (aYear !== null && (Math.floor(aYear) !== aYear || aYear < MIN_ANALYSIS_YEAR || aYear > MAX_ANALYSIS_YEAR)) {
    throw new EngineError('OUT_OF_RANGE', 'assumptions.analysis_year', `finance: analysis_year must be an integer in ${MIN_ANALYSIS_YEAR}..${MAX_ANALYSIS_YEAR}`, { value: aYear });
  }

  const status = taxStatusIn === 'taxable' || taxStatusIn === 'tax_exempt' ? taxStatusIn : tRate > 0 ? 'taxable' : 'tax_exempt';
  const effTax = status === 'tax_exempt' ? 0 : tRate;
  if (status === 'tax_exempt' && tRate > 0) {
    warnings.push(w('TAX_EXEMPT_RATE_IGNORED', 'info', `Owner is tax-exempt; the entered tax rate (${tRate}) is ignored and no depreciation tax shield is counted.`, 'finance.cashflows'));
  }

  // Capex (year 0).
  let capexTotal = 0;
  for (let i = 0; i < capex_lines.length; i++) capexTotal += num(capex_lines[i].cost_usd, `finance.capex_lines[${i}].cost_usd`, { min: 0 });

  // ITC (year 1), from incentives.computeItc.
  const itcTotal = itc ? num(itc.total_usd ?? 0, 'finance.itc.total_usd', { min: 0 }) : 0;
  if (itcTotal > capexTotal + 1e-9) throw new EngineError('CONSTRAINT', 'finance.itc.total_usd', 'finance: ITC exceeds total capex');
  if (status === 'tax_exempt' && itcTotal > 0) {
    warnings.push(w('ITC_ELECTIVE_PAY', 'warn', 'Tax-exempt owner: the ITC is modelled as an elective (direct) payment under 26 U.S.C. §6417 in year 1. Elective pay can be reduced or denied if the domestic-content requirement is not met; confirm eligibility and timing with a qualified tax advisor.', 'finance.itc'));
  }
  if (status === 'taxable' && itcTotal > 0) {
    warnings.push(w('ITC_TAX_APPETITE', 'info', 'The ITC and depreciation losses are assumed to be fully usable against the owner\'s tax liability in the year they arise; confirm with a qualified tax advisor.', 'finance.itc'));
  }

  // MACRS.
  const bonusEnabled = !!(macrs && macrs.bonus_enabled);
  const bonusFraction = optNum(macrs && macrs.bonus_fraction, FINANCE_MODULE_DEFAULTS.bonus_fraction.value);
  const nonEnergy = resolveNonEnergyClass(macrs);
  const mc = macrsByClass({
    lines: capex_lines, amounts: capex_lines.map((l) => l.cost_usd), total_usd: capexTotal, itc_usd: itcTotal,
    horizon_years: N, bonus_enabled: bonusEnabled, bonus_fraction: bonusFraction, non_energy: nonEnergy,
  });
  const basis = mc.total_basis_usd;
  const dep = mc.schedule;
  if (bonusEnabled) {
    warnings.push(w('BONUS_DEPRECIATION_VERIFY', 'warn', 'Bonus depreciation is on. Eligibility changed under OBBBA and is unverified in this study [S30 M]; verify with a qualified tax advisor.', 'finance.bonus_enabled'));
  }

  // Sizes for O&M and replacements, taken from the capex lines.
  const pvLine = lineCost(capex_lines, 'pv');
  const bessLine = lineCost(capex_lines, 'bess');
  const gensetLine = lineCost(capex_lines, 'genset');
  const pv_kwdc = pvLine ? pvLine.qty / 1000 : 0;
  const bessCapex = bessLine ? bessLine.cost_usd : 0;
  const genset_new_kw = gensetLine ? gensetLine.qty : 0;
  let pv_kwac = sizes && typeof sizes.pv_kwac === 'number' && Number.isFinite(sizes.pv_kwac) ? sizes.pv_kwac : null;
  if (pv_kwac === null && pv_kwdc > 0) {
    pv_kwac = pv_kwdc; // conservative fallback: replacement priced on kWdc ≥ kWac
    warnings.push(w('FINANCE_PV_KWAC_ASSUMED', 'info', 'Inverter kWac not supplied to finance; inverter replacement priced on PV kWdc (conservative).', 'finance.cashflows'));
  }
  if (pv_kwac === null) pv_kwac = 0;

  const omPv = num(om && om.pv_usd_per_kwdc_yr, 'assumptions.om.pv_usd_per_kwdc_yr', { min: 0 });
  const omBess = num(om && om.bess_fraction_capex_yr, 'assumptions.om.bess_fraction_capex_yr', { min: 0 });
  const omGenKw = num(om && om.genset_usd_per_kw_yr, 'assumptions.om.genset_usd_per_kw_yr', { min: 0 });
  const omGenKwh = num(om && om.genset_usd_per_kwh, 'assumptions.om.genset_usd_per_kwh', { min: 0 });
  const invYear = num(replacements && replacements.inverter_year, 'assumptions.replacements.inverter_year', { min: 0 });
  const invRate = num(replacements && replacements.inverter_usd_per_wac, 'assumptions.replacements.inverter_usd_per_wac', { min: 0 });
  const bessReplFrac = num(replacements && replacements.bess_cost_fraction != null ? replacements.bess_cost_fraction : MD.bess_replacement_cost_fraction.value, 'assumptions.replacements.bess_cost_fraction', { min: 0 });
  const bessDecline = num(replacements && replacements.bess_price_decline_per_yr != null ? replacements.bess_price_decline_per_yr : MD.bess_replacement_price_decline_per_yr.value, 'assumptions.replacements.bess_price_decline_per_yr', { min: 0 });
  if (bessDecline >= 1) throw new EngineError('OUT_OF_RANGE', 'assumptions.replacements.bess_price_decline_per_yr', 'finance: BESS price decline must be < 1');
  const salvageMethod = replacements && replacements.bess_salvage != null ? (isQuantityLike(replacements.bess_salvage) ? replacements.bess_salvage.value : replacements.bess_salvage) : MD.bess_salvage.value;
  if (salvageMethod !== 'straight_line' && salvageMethod !== 'none') {
    throw new EngineError('TYPE', 'assumptions.replacements.bess_salvage', "finance: bess_salvage must be 'straight_line' or 'none'");
  }

  const fuelPrice = genset_fuel === 'natural_gas'
    ? optNum(fuel && fuel.natural_gas_usd_per_gal_equiv, null)
    : optNum(fuel && fuel.diesel_usd_per_gal, null);

  const invYears = pv_kwac > 0 ? inverterReplacementYears(invYear, N) : [];
  const invCostToday = pv_kwac * 1000 * invRate;
  const yearIsInv = new Array(N + 1).fill(false);
  for (let i = 0; i < invYears.length; i++) yearIsInv[invYears[i]] = true;

  // Annual flows.
  const rows = [];
  rows.push({ year: 0, capex_usd: -capexTotal, om_usd: 0, fuel_usd: 0, replacement_usd: 0, salvage_usd: 0, bill_savings_usd: 0, itc_usd: 0, tax_benefit_usd: 0, net_usd: -capexTotal, cumulative_usd: -capexTotal });
  const gElec = 1 + eElec;
  const gOm = 1 + eOm;
  const gFuel = 1 + eFuel;
  let escElec = 1;
  let escOm = 1;
  let escFuel = 1;
  let cumulative = -capexTotal;
  let fuelMissingWarned = false;
  const bessReplYears = [];
  const bessReplCosts = []; // nominal cost of each BESS replacement, aligned with bessReplYears
  const gDecl = 1 - bessDecline;
  let declBess = 1; // (1 − d)^(t − 1)
  // LCOE accumulators (discounted): costs net of incentives and depreciation shield; delivered kWh.
  const g = 1 + r;
  let df = 1;
  let pvCosts = capexTotal;
  let pvEnergy = 0;

  for (let t = 1; t <= N; t++) {
    df /= g;
    const y = yearly[t - 1];
    if (!y || y.year !== t) throw new EngineError('CONSTRAINT', `yearly[${t - 1}].year`, `finance: yearly[${t - 1}].year must equal ${t}`);
    const billSavings1 = num(y.bill_savings_usd, `yearly[${t - 1}].bill_savings_usd`);
    const billSavings = billSavings1 * escElec;

    const genKwhDelta = optNum(y.genset_kwh, 0) - optNum(y.genset_kwh_before, 0);
    const omToday = omPv * pv_kwdc + omBess * bessCapex + omGenKw * genset_new_kw + omGenKwh * (genKwhDelta > 0 ? genKwhDelta : 0);
    const omCost = omToday * escOm;

    const galDelta = optNum(y.genset_fuel_gal, 0) - optNum(y.genset_fuel_gal_before, 0);
    let fuelCost = 0;
    if (galDelta !== 0) {
      if (fuelPrice === null) {
        if (!fuelMissingWarned) {
          warnings.push(w('FUEL_PRICE_MISSING', 'warn', 'Generator fuel is used but no fuel price was supplied; fuel cost is counted as 0.', 'finance.cashflows'));
          fuelMissingWarned = true;
        }
      } else {
        fuelCost = galDelta * fuelPrice * escFuel;
      }
    }

    // Inverter: today's $/Wac escalated with O&M. BESS (Ruth F-6): modules share × O&M escalator × real decline path.
    let replCost = yearIsInv[t] ? invCostToday * escOm : 0;
    if (y.bess_replaced === true && bessCapex > 0) {
      const c = bessCapex * bessReplFrac * escOm * declBess;
      replCost += c;
      bessReplYears.push(t);
      bessReplCosts.push(c);
    }

    // Straight-line residual value of the last BESS replacement, credited in year N (Ruth F-6).
    let salvage = 0;
    if (t === N && salvageMethod === 'straight_line' && bessReplYears.length > 0) {
      const k = bessReplYears.length - 1;
      const tr = bessReplYears[k];
      const prevStart = k === 0 ? 1 : bessReplYears[k - 1];
      const life = tr - prevStart; // service years of the battery this one replaced
      const used = N - tr + 1; // years t_r..N
      if (life >= 1 && used < life) salvage = bessReplCosts[k] * (life - used) / life;
    }

    const itcUsd = t === 1 ? itcTotal : 0;
    const shield = effTax * dep[t];
    let taxBenefit = shield;
    if (tax_basis === 'after_tax') taxBenefit -= effTax * (billSavings - omCost - fuelCost - replCost + salvage);

    const net = billSavings - omCost - fuelCost - replCost + salvage + itcUsd + taxBenefit;
    cumulative += net;
    rows.push({
      year: t, capex_usd: 0, om_usd: -omCost, fuel_usd: -fuelCost, replacement_usd: -replCost, salvage_usd: salvage,
      bill_savings_usd: billSavings, itc_usd: itcUsd, tax_benefit_usd: taxBenefit, net_usd: net, cumulative_usd: cumulative,
    });

    pvCosts += (omCost + fuelCost + replCost - salvage - itcUsd - shield) * df;
    let delivered = optNum(y.delivered_kwh, null);
    if (delivered === null) {
      // Ruth F-9: a genset that runs less than the baseline (e.g. fewer test runs) is not microgrid-supplied energy.
      const genDelta = optNum(y.genset_kwh, 0) - optNum(y.genset_kwh_before, 0);
      delivered = optNum(y.pv_kwh, 0) - optNum(y.curtailed_kwh, 0) + (genDelta > 0 ? genDelta : 0);
    }
    pvEnergy += delivered * df;

    escElec *= gElec;
    escOm *= gOm;
    escFuel *= gFuel;
    declBess *= gDecl;
  }

  const flows = rows.map((row) => row.net_usd);
  const npvUsd = npv(r, flows);
  const irrVal = irr(flows);
  const lcoe = pvEnergy > 0 ? pvCosts / pvEnergy : null;
  const noOutlay = hasNoOutlay(flows);
  const simplePb = simplePayback(flows);
  const salvageTotal = rows[N].salvage_usd;
  if (salvageTotal > 0) {
    warnings.push(w('BESS_SALVAGE_CREDIT', 'info', `A battery replacement in year ${bessReplYears[bessReplYears.length - 1]} still has unused life at the end of the analysis; a straight-line residual value is credited in year ${N} (assumption, status V).`, 'finance.cashflows'));
  }

  warnings.push(...capexInputWarnings({ capex_lines, analysis_year: aYear }));

  // Resilience value: separate, never in flows/npv_usd.
  const resEnabled = !!(resilience_value && resilience_value.enabled);
  let resNpv = null;
  if (resEnabled) {
    const price = num(resilience_value.usd_per_kwh_unserved, 'assumptions.resilience_value.usd_per_kwh_unserved', { min: 0 });
    const kwh = num(unserved_avoided_kwh_per_yr ?? 0, 'unserved_avoided_kwh_per_yr', { min: 0 });
    const resFlows = [0];
    for (let t = 1; t <= N; t++) resFlows.push(kwh * price);
    resNpv = npv(r, resFlows);
    warnings.push(w('RESILIENCE_VALUE_SEPARATE', 'info', 'Resilience value is a separate sensitivity line [S22 H] and is not included in NPV, IRR or payback.', 'finance.resilience_value'));
  }

  const itcOut = itc
    ? { solar: itc.solar ?? null, storage: itc.storage ?? null, total_usd: itcTotal, deadline_banner: !!itc.deadline_banner }
    : { solar: null, storage: null, total_usd: 0, deadline_banner: false };

  return {
    capex_lines,
    capex_total_usd: capexTotal,
    itc: itcOut,
    depreciable_basis_usd: basis,
    macrs_schedule: dep,
    macrs_classes: mc.classes,
    bonus_enabled: bonusEnabled,
    cashflows: rows,
    npv_usd: npvUsd,
    irr: irrVal,
    simple_payback_years: simplePb,
    discounted_payback_years: discountedPayback(r, flows),
    lcoe_usd_per_kwh: lcoe,
    resilience_value: { enabled: resEnabled, npv_usd: resNpv },
    tax_status: status,
    replacement_years: { inverter: invYears, bess: bessReplYears },
    salvage_usd: salvageTotal,
    payback_note: noOutlay ? 'no_outlay' : simplePb === null ? 'not_within_horizon' : null,
    assumptions: financeAssumptions({ capex_lines, analysis_year: aYear, replacements, salvageMethod, bessReplFrac, bessDecline, nonEnergy }),
    warnings,
  };
}

// ─── customer-position metrics at the proposed price (owner decision D-v2-2) ───────────────────────

/** Extra priced key accepted by financeAtPrice besides CAPEX_LINE_ORDER (pricing.js contingency line). */
export const PRICED_CONTINGENCY_KEY = 'contingency';

function provenanceValue(result, key) {
  const p = Array.isArray(result && result.provenance) ? result.provenance.find((e) => e && e.key === key) : null;
  return p && typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null;
}

/**
 * NPV / IRR / paybacks from the customer's position at the PROPOSED PRICE (D-v2-2). Pure, deterministic, no I/O.
 *
 * Rebuilds the runFinance cash flows from a finished Result, replacing the engine cost basis with the priced lines
 * wherever the basis matters, and nothing else:
 *   * year-0 capex = −Σ price_usd (including an optional 'contingency' line);
 *   * ITC (year 1) = rate_solar × priced solar basis + rate_storage × priced storage basis, with the SAME rates and
 *     eligibility as Result.finance.itc (rate 0 stays 0). Lines map to a technology by Result capex_lines[].itc_tech,
 *     exactly as incentives.computeItc does;
 *   * MACRS recomputed per property class with macrsByClass, as runFinance (v3.1): energy basis = priced solar and
 *     storage lines − 0.5 × priced ITC [S30 M] on 5-year; non-energy basis = the other priced lines on the Result's
 *     non-energy class (Result.finance.macrs_classes). Same bonus setting and horizon truncation. With two classes the
 *     schedule is no longer proportional to the total basis, so it is never scaled. 'contingency' is in the year-0
 *     outflow only: unspent contingency is not a cost, so it is excluded from both the ITC and the MACRS basis
 *     (app/docs/tax-basis-note.md Q2). The shield delta is effective tax rate × Δdeduction.
 * Savings, O&M, fuel, replacements and salvage are NOT repriced (they stay on the engine cost basis), and the tax on the
 * net operating benefit is unchanged, so year t ≥ 1 flows are Result net_usd + ΔITC + tax × Δdeduction.
 * Discount rate and tax rate come from Result.provenance (assumptions.* Quantities); missing ⇒ EngineError, never a guess.
 *
 * @param {object} result  a runAnalysis Result (ok)
 * @param {{key: string, price_usd: number}[]} priced_lines  keys from CAPEX_LINE_ORDER plus optional 'contingency'
 * @returns {{basis: 'proposed_price', capex_total_usd: number, itc_usd: number,
 *   itc_by_tech: {tech: 'solar'|'storage', basis_usd: number, rate: number, itc_usd: number}[],
 *   depreciable_basis_usd: number, macrs_schedule: number[], macrs_classes: object[], npv_usd: number, irr: number|null,
 *   simple_payback_years: number|null, discounted_payback_years: number|null}}
 * Not tax advice: the ITC basis at the contract price and its eligibility need a qualified tax advisor.
 */
export function financeAtPrice(result, priced_lines) {
  const f = result && result.finance;
  if (!f || !Array.isArray(f.cashflows) || !Array.isArray(f.capex_lines) || f.cashflows.length < 2) {
    throw new EngineError('MISSING', 'result.finance', 'financeAtPrice: result.finance with cashflows and capex_lines is required');
  }
  if (!Array.isArray(priced_lines)) throw new EngineError('TYPE', 'priced_lines', 'financeAtPrice: priced_lines must be an array');

  // Prices by key; unknown or duplicate keys and bad prices throw.
  const price = new Map();
  for (let i = 0; i < priced_lines.length; i++) {
    const pl = priced_lines[i];
    const key = pl && pl.key;
    if (key !== PRICED_CONTINGENCY_KEY && !CAPEX_LINE_ORDER.includes(key)) {
      throw new EngineError('TYPE', `priced_lines[${i}].key`, `financeAtPrice: unknown priced line key '${key}'`);
    }
    if (price.has(key)) throw new EngineError('CONSTRAINT', `priced_lines[${i}].key`, `financeAtPrice: duplicate priced line '${key}'`);
    price.set(key, num(pl.price_usd, `priced_lines[${i}].price_usd`, { min: 0 }));
  }
  // A cost-basis line with cost > 0 must be priced (never silently drop it from the customer's price).
  for (let i = 0; i < f.capex_lines.length; i++) {
    const l = f.capex_lines[i];
    if (l && l.cost_usd > 0 && !price.has(l.id)) {
      throw new EngineError('MISSING', `priced_lines.${l.id}`, `financeAtPrice: capex line '${l.id}' has a cost but no price`);
    }
  }

  const N = f.cashflows.length - 1;
  const r = provenanceValue(result, 'assumptions.discount_rate');
  if (r === null) throw new EngineError('MISSING', 'provenance.assumptions.discount_rate', 'financeAtPrice: discount rate not found in Result.provenance');
  let effTax = 0;
  if (f.tax_status !== 'tax_exempt') {
    const t = provenanceValue(result, 'assumptions.tax_rate');
    if (t === null) throw new EngineError('MISSING', 'provenance.assumptions.tax_rate', 'financeAtPrice: tax rate not found in Result.provenance');
    effTax = t;
  }

  // Year-0 capex at price: Σ in Result capex_lines order (same order as runFinance), then contingency.
  const contingency = price.has(PRICED_CONTINGENCY_KEY) ? price.get(PRICED_CONTINGENCY_KEY) : 0;
  let linesTotal = 0;
  const basisTech = { solar: 0, storage: 0 };
  for (let i = 0; i < f.capex_lines.length; i++) {
    const l = f.capex_lines[i];
    const p = price.has(l.id) ? price.get(l.id) : 0;
    linesTotal += p;
    if (l.itc_tech === 'solar' || l.itc_tech === 'storage') basisTech[l.itc_tech] += p;
  }
  const capexTotal = contingency > 0 ? linesTotal + contingency : linesTotal;

  // ITC at price: same rates (eligibility unchanged). Contingency is excluded (unspent contingency is not a cost; tax-basis note Q2).
  const rateOf = (tech) => (f.itc && f.itc[tech] && typeof f.itc[tech].rate === 'number' && Number.isFinite(f.itc[tech].rate) ? f.itc[tech].rate : 0);
  const itcByTech = ['solar', 'storage'].map((tech) => ({ tech, basis_usd: basisTech[tech], rate: rateOf(tech), itc_usd: basisTech[tech] * rateOf(tech) }));
  const itcTotal = itcByTech[0].itc_usd + itcByTech[1].itc_usd;
  if (itcTotal > capexTotal + 1e-9) throw new EngineError('CONSTRAINT', 'financeAtPrice.itc', 'financeAtPrice: ITC exceeds total price');

  // MACRS at price, recomputed per property class (v3.1): energy = priced ITC lines − 0.5 × priced ITC [S30 M] on 5-year;
  // non-energy = other priced lines on the Result's non-energy class. Contingency excluded. Same bonus setting as the Result.
  const depOld = Array.isArray(f.macrs_schedule) ? f.macrs_schedule : new Array(N + 1).fill(0);
  const ne = Array.isArray(f.macrs_classes) ? f.macrs_classes.find((c) => c && c.class === 'non_energy') : null;
  let bonusFraction;
  if (ne && typeof ne.bonus_fraction === 'number' && ne.bonus_fraction > 0) bonusFraction = ne.bonus_fraction;
  else {
    const bf = provenanceValue(result, 'assumptions.macrs.bonus_fraction');
    bonusFraction = bf === null ? FINANCE_MODULE_DEFAULTS.bonus_fraction.value : bf;
  }
  // A pre-v3.1 Result has no macrs_classes: it was computed with every line on 5-year, so keep that.
  const nonEnergy = ne ? { value: ne.years, source: ne.source } : { value: 5, source: 'S30' };
  const mc = macrsByClass({
    lines: f.capex_lines, amounts: f.capex_lines.map((l) => (price.has(l.id) ? price.get(l.id) : 0)), total_usd: linesTotal,
    itc_usd: itcTotal, horizon_years: N, bonus_enabled: !!f.bonus_enabled, bonus_fraction: bonusFraction, non_energy: nonEnergy,
  });
  const depNew = mc.schedule;

  const flows = new Array(N + 1);
  flows[0] = -capexTotal;
  for (let t = 1; t <= N; t++) {
    const row = f.cashflows[t];
    const itcNew = t === 1 ? itcTotal : 0;
    const dShield = effTax * ((depNew[t] || 0) - (depOld[t] || 0));
    flows[t] = row.net_usd + (itcNew - (row.itc_usd || 0)) + dShield;
  }

  return {
    basis: 'proposed_price',
    capex_total_usd: capexTotal,
    itc_usd: itcTotal,
    itc_by_tech: itcByTech,
    depreciable_basis_usd: mc.total_basis_usd,
    macrs_schedule: depNew,
    macrs_classes: mc.classes,
    npv_usd: npv(r, flows),
    irr: irr(flows),
    simple_payback_years: simplePayback(flows),
    discounted_payback_years: discountedPayback(r, flows),
  };
}

// ─── input checks and exposed assumptions ────────────────────────────────────────────────────────

/**
 * Warnings that read only the capex lines: stale benchmarks (Ruth F-7), PV price floor (Zed F9), outdoor BESS fire
 * scope (Grace F-02) and isolation device scope (Grace F-10). `analysis_year` comes from assumptions (never the system clock).
 */
export function capexInputWarnings({ capex_lines, analysis_year = null }) {
  const MD = FINANCE_MODULE_DEFAULTS;
  const out = [];
  const used = capex_lines.filter((l) => l && typeof l.cost_usd === 'number' && l.cost_usd > 0);
  const benchmarked = used.filter((l) => typeof l.benchmark_year === 'number' && Number.isFinite(l.benchmark_year));
  if (benchmarked.length > 0) {
    if (analysis_year === null) {
      out.push(w('BENCHMARK_AGE_UNCHECKED', 'info', 'No analysis year was supplied, so the age of the cost benchmarks was not checked.', 'finance.capex_lines'));
    } else {
      const limit = analysis_year - MD.benchmark_stale_age_years.value;
      const stale = benchmarked.filter((l) => l.benchmark_year <= limit);
      if (stale.length > 0) {
        const list = stale.map((l) => `${l.label} (${l.benchmark_year} benchmark [${l.source}])`).join('; ');
        out.push(w('BENCHMARK_STALE', 'warn', `Cost benchmarks at least ${MD.benchmark_stale_age_years.value} years older than the analysis year ${analysis_year}: ${list}. Benchmarks this old are likely high for batteries (docs/07 §7.1); replace them with current quotes.`, 'finance.capex_lines'));
      }
    }
  }
  const pv = capex_lines.find((l) => l && l.id === 'pv');
  if (pv && pv.qty > 0 && typeof pv.unit_cost === 'number' && pv.unit_cost < MD.pv_price_floor_usd_per_wdc.value) {
    out.push(w('PV_PRICE_BELOW_FLOOR', 'warn', `PV cost ${pv.unit_cost} USD/Wdc is below ${MD.pv_price_floor_usd_per_wdc.value} USD/Wdc; it looks like a module or equipment-only price, not an installed commercial price (docs/07 §7.1 range 1.40–2.60 USD/Wdc).`, 'finance.capex_lines'));
  }
  const fire = capex_lines.find((l) => l && l.id === 'bess_fire');
  if (fire && fire.qty > 0 && fire.siting === 'outdoor' && !(fire.cost_usd > 0)) {
    out.push(w('BESS_FIRE_SCOPE_IN_QUOTE', 'warn', 'No separate fire protection / detection cost is carried for the outdoor battery; it is assumed to be in the vendor quote. Confirm the quote covers detection, suppression, spacing and fire-department access.', 'finance.capex_lines'));
  }
  const iso = capex_lines.find((l) => l && l.id === 'isolation_device');
  if (iso && iso.qty > 0 && !(iso.cost_usd > 0)) {
    out.push(w('ISOLATION_DEVICE_IN_CONTROLS', 'info', 'The utility isolation device / transfer switch is assumed to be inside the controls and switchgear allowance [S50]; enter a quote to price it separately.', 'finance.capex_lines'));
  }
  return out;
}

function q(def, value, source) {
  return { value, unit: def.unit, source, note: def.note };
}

function financeAssumptions({ capex_lines, analysis_year, replacements, salvageMethod, bessReplFrac, bessDecline, nonEnergy }) {
  const MD = FINANCE_MODULE_DEFAULTS;
  const srcIf = (raw, def) => (raw === null || raw === undefined ? def.source : srcOf(raw, 'user'));
  const fire = capex_lines.find((l) => l && l.id === 'bess_fire');
  const iso = capex_lines.find((l) => l && l.id === 'isolation_device');
  const ic = capex_lines.find((l) => l && l.id === 'interconnection');
  return {
    analysis_year: { value: analysis_year, unit: 'yr', source: 'user' },
    bess_replacement_cost_fraction: q(MD.bess_replacement_cost_fraction, bessReplFrac, srcIf(replacements && replacements.bess_cost_fraction, MD.bess_replacement_cost_fraction)),
    bess_replacement_price_decline_per_yr: q(MD.bess_replacement_price_decline_per_yr, bessDecline, srcIf(replacements && replacements.bess_price_decline_per_yr, MD.bess_replacement_price_decline_per_yr)),
    bess_salvage: q(MD.bess_salvage, salvageMethod, srcIf(replacements && replacements.bess_salvage, MD.bess_salvage)),
    bess_fire_fraction: fire ? { value: fire.unit_cost, unit: 'fraction', source: fire.source, siting: fire.siting ?? null, note: 'V: docs/07 §7.1 3–8 % of BESS capex; NFPA 855 [S08] drives the requirement, not the number.' } : null,
    isolation_device_usd: iso ? { value: iso.unit_cost, unit: 'USD', source: iso.source, note: MD.isolation_device_usd.note } : null,
    interconnection_usd: ic ? { value: ic.unit_cost, unit: 'USD', source: ic.source, note: MD.interconnection_usd.note } : null,
    macrs_energy_class_years: q(MD.macrs_energy_class_years, MD.macrs_energy_class_years.value, MD.macrs_energy_class_years.source),
    macrs_non_energy_class_years: q(MD.macrs_non_energy_class_years, nonEnergy.value, nonEnergy.source),
    pv_price_floor_usd_per_wdc: q(MD.pv_price_floor_usd_per_wdc, MD.pv_price_floor_usd_per_wdc.value, MD.pv_price_floor_usd_per_wdc.source),
    benchmark_stale_age_years: q(MD.benchmark_stale_age_years, MD.benchmark_stale_age_years.value, MD.benchmark_stale_age_years.source),
  };
}
