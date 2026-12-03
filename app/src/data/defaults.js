// defaults.js: the defaults catalogue. Owner: data-schema-engineer (Sam).
// Contract: app/docs/adr/0002-contracts.md section 5.1. Requirement: REQ-ENG-15 (every default is {value, unit, source}).
//
// Every default below is a Quantity {value, unit, source, note}. `source` is an S## ID from docs/sources.md,
// "user" (a stated assumption) or "quote". Source status (H/M/V) is copied from docs/sources.md into
// DEFAULT_LIST[].status; the status of the VALUE itself is given in `note` where docs/ says it differs.
//
// HONESTY NOTES (evidence-grading skill):
//   * Several docs/07 benchmark values are status M with no S-ID of their own (carport adder, genset $/kW,
//     O&M figures, aux load). They are recorded as source "user" with the docs section in the note, because
//     the contract allows only S##, user or quote. They are NOT verified numbers.
//   * Placeholders with no source in docs/ (tax_rate, fuel prices, escalation.fuel, resilience $/kWh) are marked
//     "PLACEHOLDER" in the note; the economics-finance-analyst owns the final value and source (ADR open item).
//   * Pack prices ($70-108/kWh, S17) are never used as installed cost (REQ-NEG-10).

import { q, UNITS, SCHEMA_VERSIONS } from '../engine/schema.js';

// status of the cited source in docs/sources.md (user/quote have no status)
const SOURCE_STATUS = Object.freeze({
  S08: 'H', S11: 'H', S13: 'H', S14: 'H', S16: 'H', S18: 'M', S21: 'M', S35: 'H', S38: 'H', S39: 'M', S50: 'M', S54: 'H', S56: 'H',
});

// [path, label, value, unit, source, note]  (fixed order = Result.provenance order, ADR 0002 section 4)
const TABLE = [
  ['design.pv.dc_ac_ratio', 'PV DC/AC ratio', 1.2, 'ratio', 'S13', 'PVWatts default DC/AC ratio is 1.2 (docs/02).'],
  ['design.pv.system_loss', 'PV system loss', 0.14, 'fraction', 'S13', 'PVWatts 14 % default system loss breakdown.'],
  ['design.pv.inverter_eff', 'PV inverter efficiency', 0.96, 'fraction', 'S11', 'PVWatts V8 default inverter efficiency 96 %.'],
  ['design.bess.rte_ac', 'Battery AC round-trip efficiency', 0.88, 'fraction', 'S38', 'docs/04 default 0.88 (range 0.80 to 0.92); applied once, split as sqrt per direction.'],
  ['design.bess.soc_min', 'Battery operator reserve (minimum state of charge)', 0.1, 'fraction', 'user', 'docs/04 default 0.10 of usable energy, an operator reserve ON TOP of vendor-usable kWh. Set 0 if your quote already nets out a reserve.'],
  ['design.bess.soc_max', 'Battery maximum state of charge', 1.0, 'fraction', 'user', 'docs/04 default 1.00 of usable energy.'],
  ['design.bess.aux_fraction', 'Battery auxiliary load (share of nameplate kWh, continuous kW)', 0.005, 'fraction', 'user', 'docs/04 §4.1: 0.5 % of kWh capacity as continuous kW (status M, no S-ID).'],
  ['design.genset.f0_gal_per_h_per_kw', 'Genset fuel curve intercept (diesel)', 0.0066, 'gal/h/kW', 'S21', 'docs/05: 0.0066 gal/h per kW rated, fitted to typical curves (status M); user-overridable.'],
  ['design.genset.f1_gal_per_kwh', 'Genset fuel curve slope (diesel)', 0.068, 'gal/kWh', 'S21', 'docs/05: 0.068 gal/kWh (status M); full-load about 14 to 15 kWh/gal.'],
  ['design.genset.min_load_ratio', 'Genset minimum load ratio', 0.3, 'fraction', 'S21', 'docs/05: 30 % of rated, below which diesel wet stacking occurs (status M).'],
  ['design.genset.test_hours_per_yr', 'Genset readiness test hours per year', 52, 'h/yr', 'S35', '1 h/week; 40 CFR 60 Subpart IIII limits emergency engines to 100 h/yr maintenance and readiness (REQ-ENG-08 AC4).'],
  ['assumptions.horizon_years', 'Analysis horizon', 25, 'yr', 'user', 'docs/07 §7.3 default N = 25.'],
  ['assumptions.discount_rate', 'Discount rate (nominal)', 0.07, 'fraction', 'S18', 'docs/07 §7.3 default 7 % nominal; Lazard LCOE+ (status M). Single nominal convention.'],
  ['assumptions.tax_rate', 'Income tax rate', 0.21, 'fraction', 'user', 'Generic C-corporation federal rate, 26 USC 11(b) (per economics-finance-analyst; not in docs/, status V). Tax-exempt owners: set 0 (the three sample sites do). Not tax advice; confirm with a qualified tax advisor.'],
  ['assumptions.escalation.electricity', 'Electricity rate escalation', 0.025, 'fraction/yr', 'user', 'docs/07 §7.2: utility rates 2.0 to 3.0 %/yr (user); matches the sample tariff 2.5 %.'],
  ['assumptions.escalation.om', 'O&M escalation', 0.025, 'fraction/yr', 'user', 'docs/07 §7.2: O&M 2.5 %/yr.'],
  ['assumptions.escalation.fuel', 'Fuel price escalation', 0.025, 'fraction/yr', 'user', 'Assumed equal to O&M escalation (per economics-finance-analyst; status V).'],
  ['assumptions.degradation.pv_per_yr', 'PV degradation', 0.005, 'fraction/yr', 'S14', 'Median about 0.5 %/yr (Jordan and Kurtz 2013).'],
  ['assumptions.degradation.bess_calendar_per_yr', 'Battery calendar fade', 0.015, 'fraction/yr', 'S38', 'docs/04: about 1.5 %/yr (range 1 to 2 %), temperature dependent.'],
  ['assumptions.degradation.bess_cycle_per_fec', 'Battery cycle fade per full equivalent cycle', 0.000035, 'fraction/FEC', 'S39', 'docs/04 linear model coefficient (BLAST-Lite, status M).'],
  ['assumptions.degradation.bess_replace_soh', 'Battery replacement state of health', 0.8, 'fraction', 'S38', 'End-of-life convention of 80 % SOH used in cycle-life studies.'],
  ['assumptions.pv_density_kwdc_per_m2', 'PV power density on usable roof', 0.18, 'kWdc/m2', 'user', 'docs/artifacts/site-notes.md (about 470 kWdc on 2,600 m2).'],
  ['assumptions.capex.pv_roof_usd_per_wdc', 'Commercial rooftop PV installed cost', 1.8, 'USD/Wdc', 'S16', 'docs/07 §7.1: $1.80/Wdc, range 1.40 to 2.60 (value status M; ATB 2024 order of magnitude, also S54). Local quotes govern.'],
  ['assumptions.capex.pv_carport_adder_usd_per_wdc', 'PV carport structural adder', 0.6, 'USD/Wdc', 'user', 'docs/07 §7.1: +$0.60/Wdc vs roof (status M, no S-ID).'],
  ['assumptions.capex.bess_usd_per_kwh', 'Commercial BESS installed cost (usable kWh)', 550, 'USD/kWh', 'S16', 'docs/07 §7.1: $550/kWh usable installed (status M; ATB 2024, also S54). NOT a pack price; below $200/kWh triggers the pack-price guard (REQ-NEG-10).'],
  ['assumptions.capex.genset_usd_per_kw', 'Diesel genset installed cost incl. ATS', 700, 'USD/kW', 'user', 'docs/07 §7.1: $700/kW (status M, no S-ID), range 450 to 1,100. Applies to source "new" only.'],
  ['assumptions.capex.controls_fraction', 'Microgrid controller, switchgear and engineering (share of DER capex)', 0.15, 'fraction', 'S50', 'docs/07 §7.1: 10 to 20 % of DER capex (Phase I Microgrid Cost Study, status M).'],
  ['assumptions.capex.controls_min_usd', 'Controls minimum for an islanding microgrid', 150000, 'USD', 'S50', 'docs/07 §7.1: $150k minimum for a true islanding microgrid (status M).'],
  ['assumptions.capex.bess_fire_fraction', 'BESS fire protection, indoor siting (share of BESS capex)', 0.05, 'fraction', 'user', 'docs/07 §7.1: 3 to 8 % of BESS capex. The percentage is a user assumption, status V: S08 (NFPA 855) supports the REQUIREMENT for fire protection, not the number. Replace with a vendor or fire-protection-engineer quote.'],
  ['assumptions.capex.bess_fire_fraction_outdoor', 'BESS fire protection, outdoor siting (share of BESS capex)', 0.03, 'fraction', 'user', 'V: low end of the docs/07 §7.1 3 to 8 % range (itself V). The percentage is a user assumption: S08 (NFPA 855) supports the REQUIREMENT for fire protection, not the number. 0 means "scope in vendor quote". Matches finance.js FINANCE_MODULE_DEFAULTS.bess_fire_fraction_outdoor. Replace with a vendor or fire-protection-engineer quote.'],
  ['assumptions.capex.interconnection_usd', 'Utility interconnection / upgrade costs', 0, 'USD', 'user', "V: utility-side interconnection / upgrade costs; enter the utility's estimate. v3.1, optional (absent means 0). Excluded from the ITC basis (48E qualified interconnection property for <= 5 MW AC is unverified here) and depreciated in the non-energy MACRS class. Matches finance.js FINANCE_MODULE_DEFAULTS.interconnection_usd. Tax treatment to be confirmed by a qualified tax adviser."],
  ['assumptions.om.pv_usd_per_kwdc_yr', 'PV O&M', 18, 'USD/kWdc-yr', 'user', 'docs/07 §7.2: $18/kWdc-yr (status M, no S-ID).'],
  ['assumptions.om.bess_fraction_capex_yr', 'BESS O&M (share of BESS capex per year)', 0.025, 'fraction-of-capex/yr', 'user', 'docs/07 §7.2: 2.5 % of capex/yr (status M, no S-ID).'],
  ['assumptions.om.genset_usd_per_kw_yr', 'Genset fixed O&M', 15, 'USD/kW-yr', 'user', 'docs/07 §7.2: $15/kW-yr (status M, no S-ID).'],
  ['assumptions.om.genset_usd_per_kwh', 'Genset variable O&M', 0.02, 'USD/kWh', 'user', 'docs/07 §7.2: $0.02 per kWh run (status M, no S-ID).'],
  ['assumptions.replacements.inverter_year', 'Inverter replacement year', 13, 'year-index', 'user', 'docs/07 §7.2: year 13 (status M, no S-ID).'],
  ['assumptions.replacements.inverter_usd_per_wac', 'Inverter replacement cost', 0.1, 'USD/Wac', 'user', 'docs/07 §7.2: $0.10/Wac (status M, no S-ID).'],
  ['assumptions.fuel.diesel_usd_per_gal', 'Diesel price', 5.13, 'USD/gal', 'user', 'EIA No. 2 diesel retail, Jan to Oct 2026 average (per economics-finance-analyst; status V, not in docs/). Replace with a local quote.'],
  ['assumptions.fuel.natural_gas_usd_per_gal_equiv', 'Natural gas price (diesel-gallon equivalent)', 1.6, 'USD/gal', 'user', 'PLACEHOLDER (status V, per economics-finance-analyst); the v1 genset fuel curve is calibrated for diesel.'],
  ['assumptions.resilience_value.usd_per_kwh_unserved', 'Value of unserved critical energy', 0, 'USD/kWh-unserved', 'user', 'PLACEHOLDER 0: enter a customer-class value from the LBNL ICE Calculator (S22, docs/03 §3.4). Separate line, never in base NPV (REQ-ECO-06 AC3).'],
  ['assumptions.emissions.diesel_kg_co2_per_gal', 'Diesel CO2 emission factor', 10.2, 'kg/gal', 'S56', 'EPA GHG emission factors hub, about 10.2 kg CO2/gal.'],
  ['assumptions.pricing.markup', 'Proposal markup', 0.15, 'fraction', 'user', 'ADR 0002 §1.5; bounded 0 to 40 % (REQ-PRO-02).'],
  ['assumptions.genset.spinning_reserve_fraction', 'Spinning reserve held in islanded hours (share of island load)', 0.1, 'fraction', 'user', 'V2-15 (Hana D-07). User assumption, status V: docs/05 §5.5 and docs/01 name the rule (genset or BESS headroom >= X % of load, "default 10 %") but cite no standard; no S-ID in docs/sources.md supports 10 %. Bounded 0 to 0.5; 0 disables the rule. Confirm with the microgrid controls engineer (islanding stability study).'],
];

function deepFreeze(o) {
  if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

function setPath(root, path, value) {
  const parts = path.split('.');
  let cur = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] === undefined) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

const built = { design: { pv: {}, bess: {}, genset: {} }, assumptions: {} };
const list = [];
for (const [path, label, value, unit, source, note] of TABLE) {
  if (!UNITS.includes(unit)) throw new Error(`defaults.js: unknown unit ${unit} for ${path}`);
  setPath(built, path, q(value, unit, source, note));
  list.push({ key: path, label, value, unit, source, status: SOURCE_STATUS[source] ?? null, note });
}
// design.bess.resilience_soc_floor has no default Quantity: null means "no resilience floor" (ADR 0002 section 1.4).
built.design.bess.resilience_soc_floor = null;

/** Frozen nested object of Quantities mirroring ADR 0002 sections 1.4 and 1.5 (REQ-ENG-15 AC1 test target). */
export const DEFAULTS = deepFreeze(built);

/** Flat list in fixed order: { key, label, value, unit, source, status, note }. Result.provenance follows this order. */
export const DEFAULT_LIST = deepFreeze(list);

/** key -> human label, for provenance tables and the assumptions form. */
export const DEFAULT_LABELS = deepFreeze(Object.fromEntries(list.map((e) => [e.key, e.label])));

const copy = (x) => JSON.parse(JSON.stringify(x));

/**
 * Optional (non-Quantity) design and assumption choices, each with a default and a source (Grace F-04/06/07, Ruth F-4).
 * They are plain fields rather than Quantities (no unit applies), so Result.provenance order is unchanged.
 * status: V = unverified user assumption; the qualified reviewer is named in the note.
 */
export const OPTION_DEFAULTS = deepFreeze({
  'design.bess.grid_forming': { value: true, source: 'user', status: 'V', note: 'Assumes the battery inverter is grid-forming (can start and hold an island). Set false for a grid-following inverter; PV-only or grid-following BESS cannot run during an outage (Grace F-04). Confirm with the inverter vendor.' },
  'design.transition': { value: 'break_before_make', source: 'user', status: 'V', note: 'Assumes a short outage on transfer (break-before-make). "seamless" needs a vendor-confirmed fast transfer; do not assume it. Confirm with the controls vendor (Grace F-06).' },
  'design.genset.nfpa110_level': { value: null, source: 'user', status: 'V', note: 'NFPA 110 Level 1 or 2 is a user input (null = not stated). Confirm with the AHJ and a licensed engineer (Grace F-07).' },
  'design.genset.nfpa110_class': { value: null, source: 'user', status: 'V', note: 'NFPA 110 Class = required run hours at rated load (for example 72). User input (null = not stated); the tank-hours check is a warning only, not code sign-off (Grace F-07).' },
  'assumptions.macrs.non_energy_class_years': { value: 7, source: 'user', status: 'V', note: 'V: confirm asset class with a tax adviser. MACRS recovery period (5, 7 or 15 years, half-year convention, IRS Pub. 946 Table A-1) for the genset, controls/switchgear, isolation device and interconnection lines. Solar and storage energy property stays on 5-year [S30 M]. Matches finance.js FINANCE_MODULE_DEFAULTS.macrs_non_energy_class_years (v3.1).' },
  'assumptions.tax_status': { value: 'taxable', source: 'user', status: 'V', note: 'Owner tax status. "tax_exempt" owners (schools, clinics, municipalities) would use elective pay (direct pay) instead of a tax shield; the three sample sites are tax_exempt. Not tax advice; confirm with a qualified tax advisor (Ruth F-4).' },
});

/** Deep copy of the default Design: sizes 0, genset source 'none'. Valid against validateDesign. */
export function makeDefaultDesign() {
  const d = DEFAULTS.design;
  return copy({
    schema_version: SCHEMA_VERSIONS.design,
    transition: OPTION_DEFAULTS['design.transition'].value,
    pv: { kwdc: 0, mount: 'roof', dc_ac_ratio: d.pv.dc_ac_ratio, system_loss: d.pv.system_loss, inverter_eff: d.pv.inverter_eff },
    bess: {
      kwh_nameplate: 0, kwh_usable: 0, kw: 0,
      rte_ac: d.bess.rte_ac, soc_min: d.bess.soc_min, soc_max: d.bess.soc_max,
      resilience_soc_floor: d.bess.resilience_soc_floor, aux_fraction: d.bess.aux_fraction, siting: 'outdoor',
      grid_forming: OPTION_DEFAULTS['design.bess.grid_forming'].value,
    },
    genset: {
      source: 'none', rated_kw: 0, tank_gal: 0, fuel: 'diesel',
      f0_gal_per_h_per_kw: d.genset.f0_gal_per_h_per_kw, f1_gal_per_kwh: d.genset.f1_gal_per_kwh, min_load_ratio: d.genset.min_load_ratio,
      dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false,
      nfpa110_level: null, nfpa110_class: null,
      test_hours_per_yr: d.genset.test_hours_per_yr,
    },
    dispatch: { islanded_strategy: 'LF', peak_shaving: true, allow_export: true, export_cap_kw: null },
  });
}

/** V2-15 default spinning-reserve fraction (user assumption, status V), used when the input omits it. */
export const DEFAULT_SPINNING_RESERVE_FRACTION = DEFAULTS.assumptions.genset.spinning_reserve_fraction.value;

/** Deep copy of the default Assumptions: ITC dates null (no ITC until the user supplies them), FEOC unchecked. */
export function makeDefaultAssumptions() {
  const a = DEFAULTS.assumptions;
  return copy({
    schema_version: SCHEMA_VERSIONS.assumptions,
    horizon_years: a.horizon_years,
    discount_rate: a.discount_rate,
    tax_rate: a.tax_rate,
    tax_status: OPTION_DEFAULTS['assumptions.tax_status'].value,
    escalation: { electricity: a.escalation.electricity, om: a.escalation.om, fuel: a.escalation.fuel },
    degradation: {
      enabled: true,
      pv_per_yr: a.degradation.pv_per_yr, bess_calendar_per_yr: a.degradation.bess_calendar_per_yr,
      bess_cycle_per_fec: a.degradation.bess_cycle_per_fec, bess_replace_soh: a.degradation.bess_replace_soh,
    },
    pv_density_kwdc_per_m2: a.pv_density_kwdc_per_m2,
    capex: { ...a.capex },
    om: { ...a.om },
    replacements: { ...a.replacements },
    fuel: { ...a.fuel },
    itc: { begin_construction: null, placed_in_service: null, pwa: false, domestic_content: false, feoc_attested: false },
    macrs: { bonus_enabled: false },
    resilience_value: { enabled: false, usd_per_kwh_unserved: a.resilience_value.usd_per_kwh_unserved },
    emissions: { diesel_kg_co2_per_gal: a.emissions.diesel_kg_co2_per_gal },
    pricing: { markup: a.pricing.markup },
    genset: { spinning_reserve_fraction: a.genset.spinning_reserve_fraction },
  });
}

function isPlainObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}
function isQ(x) {
  return isPlainObject(x) && 'value' in x && 'unit' in x && 'source' in x;
}

/**
 * Deep merge of overrides onto base. A Quantity in `overrides` replaces the whole Quantity
 * (so {value, unit, source:'quote'} never inherits the default's source or note); arrays and
 * primitives replace; plain objects merge key by key. Neither argument is mutated.
 */
export function mergeAssumptions(base, overrides) {
  const merge = (b, o) => {
    if (o === undefined) return copy(b);
    if (isQ(o) || !isPlainObject(o) || !isPlainObject(b) || isQ(b)) return copy(o);
    const out = {};
    for (const k of Object.keys(b)) out[k] = k in o ? merge(b[k], o[k]) : copy(b[k]);
    for (const k of Object.keys(o)) if (!(k in b)) out[k] = copy(o[k]);
    return out;
  };
  return merge(base, overrides === undefined || overrides === null ? {} : overrides);
}
