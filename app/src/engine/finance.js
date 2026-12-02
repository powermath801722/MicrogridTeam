// finance.js: capex lines, nominal cash flows, MACRS tax shield, NPV / IRR / payback / LCOE,
// replacements, fuel and the separate resilience-value line.
// Owner: economics-finance-analyst (Ben). Contract: app/docs/adr/0002-contracts.md §3.10, Result.finance §4.
// Requirements: REQ-ECO-01, REQ-ECO-05, REQ-ECO-06, REQ-NEG-08, REQ-NEG-10.
// Sources: docs/07 §7.1–7.3, §7.6; docs/04 §4.1, §4.3; [S16 H] [S54 H] [S17 H] [S50 M] [S30 M] [S18 M] [S22 H] [S08 H].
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
// * MACRS: 5-year, half-year convention, basis = capex − 0.5 × ITC [S30 M]; bonus off by default.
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

/** Capex line ids in their fixed output order (ADR §3.10). */
export const CAPEX_LINE_ORDER = Object.freeze(['pv', 'pv_carport_adder', 'bess', 'bess_fire', 'genset', 'controls']);

/**
 * Provenance for each benchmark when the caller passes plain numbers (index.js unwraps Quantities).
 * A Quantity passed in its place, or `capex_sources`, overrides these. Benchmark years only apply to
 * S## sources; 'user'/'quote' lines carry benchmark_year null.
 */
export const CAPEX_BENCHMARK_PROVENANCE = Object.freeze({
  pv: Object.freeze({ source: 'S16', benchmark_year: 2024, label: 'PV array, roof (installed)' }), // ATB 2024 [S16 H]/[S54 H]; docs/07 says M
  pv_carport_adder: Object.freeze({ source: 'user', benchmark_year: null, label: 'PV carport structure adder' }), // docs/07 "structural premium", M, no S##
  bess: Object.freeze({ source: 'S16', benchmark_year: 2024, label: 'Battery storage (installed, usable kWh)' }), // ATB 2024 [S16 H]
  bess_fire: Object.freeze({ source: 'S08', benchmark_year: null, label: 'BESS fire protection / siting (indoor)' }), // docs/07 marks the 3–8 % range V
  genset: Object.freeze({ source: 'user', benchmark_year: null, label: 'New generator incl. ATS' }), // docs/07 M, no S##
  controls: Object.freeze({ source: 'S50', benchmark_year: 2018, label: 'Microgrid controller, switchgear, protection, engineering' }), // [S50 M]
});

/** Finance-module parameters that are not (yet) in defaults.js. Each is {value, unit, source}. */
export const FINANCE_MODULE_DEFAULTS = Object.freeze({
  // Battery replacement at today's installed $/kWh (no price-decline projection): conservative given [S17 H].
  bess_replacement_cost_fraction: Object.freeze({ value: 1.0, unit: 'fraction', source: 'user', note: 'V: fraction of the year-0 BESS line cost; docs/04 §4.3 says use the then-projected $/kWh, not sourced' }),
  tax_basis: Object.freeze({ value: 'after_tax', unit: 'enum', source: 'user', note: 'after_tax | depreciation_shield_only' }),
  bonus_fraction: Object.freeze({ value: 1.0, unit: 'fraction', source: 'S30', note: 'Only when macrs.bonus_enabled; OBBBA bonus rules unverified (OI-5)' }),
});

const PACK_PRICE_GUARD_USD_PER_KWH = 200; // REQ-NEG-10; requirements A-6 (V)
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
  // First year in which the cumulative sum turns ≥ 0, linearly interpolated within that year.
  let cum = values[0];
  if (cum >= 0) return 0;
  for (let t = 1; t < values.length; t++) {
    const next = cum + values[t];
    if (next >= 0) return t - 1 + -cum / values[t];
    cum = next;
  }
  return null;
}

/** Simple payback in fractional years; null = never within the horizon. 0 when there is no net outlay. */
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
 * All six lines are always returned, in CAPEX_LINE_ORDER; inactive lines have qty 0 and cost 0.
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
  const fireFrac = num(capex.bess_fire_fraction, 'assumptions.capex.bess_fire_fraction', { min: 0 });

  const pvW = pv_kwdc * 1000;
  const pvCost = pvW * pvRate;
  const carportW = mount === 'carport' ? pvW : 0;
  const carportCost = carportW * carportRate;
  const bessCost = bess_kwh * bessRate;
  const fireQty = siting === 'indoor' ? bessCost : 0;
  const fireCost = fireQty * fireFrac;
  const gensetCost = genset_new_kw * gensetRate;
  const derCost = pvCost + carportCost + bessCost + fireCost + gensetCost;
  // Controls: fraction of DER capex; the $150k floor applies only to a design that can island [S50 M].
  let ctrlCost = derCost * ctrlFrac;
  if (derCost > 0 && islanding && ctrlCost < ctrlMin) ctrlCost = ctrlMin;
  if (derCost === 0) ctrlCost = 0;

  const L = CAPEX_BENCHMARK_PROVENANCE;
  const line = (id, qty, qty_unit, unit_cost, unit_cost_unit, cost_usd, raw, itc_tech) => {
    const p = prov(id, raw);
    return { id, label: L[id].label, qty, qty_unit, unit_cost, unit_cost_unit, cost_usd, source: p.source, benchmark_year: p.benchmark_year, itc_tech };
  };
  return [
    line('pv', pvW, 'Wdc', pvRate, 'USD/Wdc', pvCost, capex.pv_roof_usd_per_wdc, 'solar'),
    line('pv_carport_adder', carportW, 'Wdc', carportRate, 'USD/Wdc', carportCost, capex.pv_carport_adder_usd_per_wdc, 'solar'),
    line('bess', bess_kwh, 'kWh', bessRate, 'USD/kWh', bessCost, capex.bess_usd_per_kwh, 'storage'),
    line('bess_fire', fireQty, 'USD', fireFrac, 'fraction', fireCost, capex.bess_fire_fraction, 'storage'),
    line('genset', genset_new_kw, 'kW', gensetRate, 'USD/kW', gensetCost, capex.genset_usd_per_kw, null),
    line('controls', derCost, 'USD', ctrlFrac, 'fraction', ctrlCost, capex.controls_fraction, null),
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
 * Depreciation deductions by cash-flow index 0..N (index 0 = 0). basis = capex − 0.5 × ITC [S30 M].
 * Bonus (off by default): bonus_fraction × basis in year 1, the remainder on MACRS_5YR_HY.
 * Deductions falling after year N are dropped (horizon < 6).
 */
export function macrsSchedule({ basis_usd, horizon_years, bonus_enabled = false, bonus_fraction = 1 }) {
  const out = new Array(horizon_years + 1).fill(0);
  const bonus = bonus_enabled ? basis_usd * bonus_fraction : 0;
  const rest = basis_usd - bonus;
  for (let k = 0; k < MACRS_5YR_HY.length; k++) {
    const y = k + 1;
    if (y > horizon_years) break;
    out[y] = rest * MACRS_5YR_HY[k] + (y === 1 ? bonus : 0);
  }
  return out;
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
 *   sizes {pv_kwac}, tax_status 'taxable'|'tax_exempt', tax_basis, replacements.bess_cost_fraction,
 *   macrs.bonus_fraction.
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
  } = params || {};
  const warnings = [];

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

  const status = tax_status === 'taxable' || tax_status === 'tax_exempt' ? tax_status : tRate > 0 ? 'taxable' : 'tax_exempt';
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
  const basis = capexTotal - 0.5 * itcTotal;
  const dep = macrsSchedule({ basis_usd: basis, horizon_years: N, bonus_enabled: bonusEnabled, bonus_fraction: bonusFraction });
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
  const bessReplFrac = optNum(replacements && replacements.bess_cost_fraction, FINANCE_MODULE_DEFAULTS.bess_replacement_cost_fraction.value);

  const fuelPrice = genset_fuel === 'natural_gas'
    ? optNum(fuel && fuel.natural_gas_usd_per_gal_equiv, null)
    : optNum(fuel && fuel.diesel_usd_per_gal, null);

  const invYears = pv_kwac > 0 ? inverterReplacementYears(invYear, N) : [];
  const invCostToday = pv_kwac * 1000 * invRate;
  const yearIsInv = new Array(N + 1).fill(false);
  for (let i = 0; i < invYears.length; i++) yearIsInv[invYears[i]] = true;

  // Annual flows.
  const rows = [];
  rows.push({ year: 0, capex_usd: -capexTotal, om_usd: 0, fuel_usd: 0, replacement_usd: 0, bill_savings_usd: 0, itc_usd: 0, tax_benefit_usd: 0, net_usd: -capexTotal, cumulative_usd: -capexTotal });
  const gElec = 1 + eElec;
  const gOm = 1 + eOm;
  const gFuel = 1 + eFuel;
  let escElec = 1;
  let escOm = 1;
  let escFuel = 1;
  let cumulative = -capexTotal;
  let fuelMissingWarned = false;
  const bessReplYears = [];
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

    let replToday = 0;
    if (yearIsInv[t]) replToday += invCostToday;
    if (y.bess_replaced === true && bessCapex > 0) {
      replToday += bessCapex * bessReplFrac;
      bessReplYears.push(t);
    }
    const replCost = replToday * escOm; // replacement prices escalate with O&M (conservative vs falling BESS prices [S17 H])

    const itcUsd = t === 1 ? itcTotal : 0;
    const shield = effTax * dep[t];
    let taxBenefit = shield;
    if (tax_basis === 'after_tax') taxBenefit -= effTax * (billSavings - omCost - fuelCost - replCost);

    const net = billSavings - omCost - fuelCost - replCost + itcUsd + taxBenefit;
    cumulative += net;
    rows.push({
      year: t, capex_usd: 0, om_usd: -omCost, fuel_usd: -fuelCost, replacement_usd: -replCost, bill_savings_usd: billSavings,
      itc_usd: itcUsd, tax_benefit_usd: taxBenefit, net_usd: net, cumulative_usd: cumulative,
    });

    pvCosts += (omCost + fuelCost + replCost - itcUsd - shield) * df;
    let delivered = optNum(y.delivered_kwh, null);
    if (delivered === null) delivered = optNum(y.pv_kwh, 0) - optNum(y.curtailed_kwh, 0) + optNum(y.genset_kwh, 0) - optNum(y.genset_kwh_before, 0);
    pvEnergy += delivered * df;

    escElec *= gElec;
    escOm *= gOm;
    escFuel *= gFuel;
  }

  const flows = rows.map((row) => row.net_usd);
  const npvUsd = npv(r, flows);
  const irrVal = irr(flows);
  const lcoe = pvEnergy > 0 ? pvCosts / pvEnergy : null;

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
    bonus_enabled: bonusEnabled,
    cashflows: rows,
    npv_usd: npvUsd,
    irr: irrVal,
    simple_payback_years: simplePayback(flows),
    discounted_payback_years: discountedPayback(r, flows),
    lcoe_usd_per_kwh: lcoe,
    resilience_value: { enabled: resEnabled, npv_usd: resNpv },
    tax_status: status,
    replacement_years: { inverter: invYears, bess: bessReplYears },
    warnings,
  };
}
