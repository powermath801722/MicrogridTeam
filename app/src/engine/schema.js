// schema.js: validation and normalisation of the Site, Design, Assumptions and Result contracts.
// Owner: data-schema-engineer (Sam). Contract: app/docs/adr/0002-contracts.md sections 0, 1 and 4.
// Requirements: REQ-ENG-15 (provenance), REQ-SEC-03 (input bounds), REQ-DAT-01 (one shared schema),
//               REQ-NEG-02 (no L3/L4 in v1), REQ-NEG-07 (usable <= nameplate), REQ-ECO-03 AC6 (ITC dates).
//
// Rules this file follows (skill: schema-contracts):
//   * Every field that has a default is a Quantity {value, unit, source}; units are checked against
//     UNITS and against the unit that field is defined with. Unknown units are rejected, never coerced.
//   * Numbers are never coerced: strings, NaN and Infinity are TYPE errors.
//   * Only this file and src/engine/index.js handle Quantity objects (unwrapQuantities, collectQuantities).
//   * Pure and deterministic: no Date, no Math.random, no I/O, no Intl.

import { EngineError, vErr } from './errors.js';

// ---------------------------------------------------------------------------
// Constants (ADR 0002 section 1.1)
// ---------------------------------------------------------------------------

export const SCHEMA_VERSIONS = Object.freeze({
  site: 'site/1',
  design: 'design/1',
  assumptions: 'assumptions/1',
  result: 'result/1',
  tariff: 'tariff/1',
});

export const HOURS_PER_YEAR = 8760;
export const CSV_MAX_BYTES = 10 * 1024 * 1024;
export const TEXT_MAX_CHARS = 200;

/** Allowed Quantity unit strings (ADR 0002 section 0.2). */
export const UNITS = Object.freeze([
  'kW', 'kWdc', 'kWac', 'kWh', 'kWh/kWdc',
  'fraction', 'ratio', 'fraction/yr', 'fraction/FEC',
  'USD', 'USD/Wdc', 'USD/Wac', 'USD/kWh', 'USD/kW', 'USD/kW-yr', 'USD/kWdc-yr', 'USD/gal', 'fraction-of-capex/yr',
  'gal', 'gal/h/kW', 'gal/kWh',
  'h', 'h/yr', 'yr', 'year-index',
  'm2', 'kWdc/m2', 'deg',
  'lb/MWh', 'kg/gal',
  'USD/kWh-unserved',
]);

export const SOURCE_PATTERN = /^(S\d\d|user|quote)$/;

export const BUILDING_TYPES = Object.freeze(['clinic', 'school', 'water_treatment', 'office', 'warehouse', 'other']);
export const LOAD_TIERS_V1 = Object.freeze(['L1', 'L2', 'synthetic', 'modelled']);
export const CRITICAL_MODES = Object.freeze(['percent', 'flat_kw', 'series']);
export const PERMIT_CLASSES = Object.freeze(['emergency_only', 'non_emergency_tier4']);
export const FUELS = Object.freeze(['diesel', 'natural_gas']);
export const EXPORT_MODES = Object.freeze(['net_metering', 'net_billing', 'none']);
export const GENSET_SOURCES = Object.freeze(['none', 'existing', 'new']);
export const DISPATCH_MODES = Object.freeze(['emergency_only', 'economic']);
export const ISLAND_STRATEGIES = Object.freeze(['LF', 'CC']);
export const PV_MOUNTS = Object.freeze(['roof', 'carport']);
export const BESS_SITINGS = Object.freeze(['outdoor', 'indoor']);
/** Grace F-06: how the load moves to the islanded source. Default 'break_before_make' (user assumption, status V). */
export const TRANSITIONS = Object.freeze(['break_before_make', 'seamless']);
/** Grace F-07: NFPA 110 Level 1 (life safety) or Level 2; user inputs, status V. */
export const NFPA110_LEVELS = Object.freeze([1, 2]);
/** Ruth F-4: owner tax status. 'tax_exempt' owners use elective pay (direct pay) instead of a tax shield. */
export const TAX_STATUSES = Object.freeze(['taxable', 'tax_exempt']);
/** Grace F-09: optional certification labels per equipment block. */
export const CERTIFICATIONS_MAX = 10;
export const CERTIFICATION_MAX_CHARS = 100;
/** Viktor F-8: tariff array caps. */
export const TARIFF_MONTHS_MAX = 12;
export const TARIFF_HOURS_MAX = 24;
/** Zed F3 / Kai: physical ceiling for one hour of PV DC energy per kWdc (kWh/kWdc). Annual sums are checked by pv.js. */
export const PV_HOURLY_MAX_KWH_PER_KWDC = 1.3;

/** PV density used for the roof limit only when validateDesign is called without Assumptions (ADR 0002 section 1.2). */
export const PV_DENSITY_FALLBACK_KWDC_PER_M2 = 0.18;

/**
 * Bounds for every numeric path (REQ-SEC-03). Viktor (security-privacy-engineer) confirms them (A-2).
 * Keys are dotted paths; a Quantity field is bounded on its `.value`. Series bounds apply per element.
 */
const B = {
  // site
  'site.location.lat_deg': [-90, 90],
  'site.location.lon_deg': [-180, 180],
  'site.location.utc_offset_h': [-12, 14],
  'site.building.floor_area_m2': [0, 1000000],
  'site.roof_area_m2': [0, 100000],
  'site.carport_spaces': [0, 10000],
  'site.load.year': [1990, 2100],
  'site.load.hourly_kw': [0, 100000],
  'site.critical.percent': [0, 1],
  'site.critical.flat_kw': [0, 100000],
  'site.critical.hourly_kw': [0, 100000],
  'site.existing_genset.rated_kw': [0, 5000],
  'site.existing_genset.tank_gal': [0, 50000],
  'site.existing_genset.install_year': [1950, 2100],
  'site.resilience_goal.duration_h': [1, 336],
  'site.resilience_goal.min_fraction_survived': [0, 1],
  'site.tariff.fixed_monthly': [0, 1000000],
  'site.tariff.energy_periods.rate_kwh': [0, 5],
  'site.tariff.demand.facility_rate_kw': [0, 500],
  'site.tariff.demand.on_peak_rate_kw': [0, 500],
  'site.tariff.export.rate_kwh': [0, 5],
  'site.tariff.escalation_pct_yr': [0, 20],
  'site.pv.profile.dc_kwh_per_kwdc': [0, PV_HOURLY_MAX_KWH_PER_KWDC],
  // design
  'design.pv.kwdc': [0, 5000],
  'design.pv.dc_ac_ratio': [1, 2],
  'design.pv.system_loss': [0, 0.5],
  'design.pv.inverter_eff': [0.5, 1],
  'design.bess.kwh_nameplate': [0, 20000],
  'design.bess.kwh_usable': [0, 20000],
  'design.bess.kw': [0, 10000],
  'design.bess.rte_ac': [0.5, 1],
  'design.bess.soc_min': [0, 1],
  'design.bess.soc_max': [0, 1],
  'design.bess.resilience_soc_floor': [0, 1],
  'design.bess.aux_fraction': [0, 0.05],
  'design.genset.rated_kw': [0, 5000],
  'design.genset.tank_gal': [0, 50000],
  'design.genset.f0_gal_per_h_per_kw': [0, 0.1],
  'design.genset.f1_gal_per_kwh': [0, 0.5],
  'design.genset.min_load_ratio': [0, 1],
  'design.genset.test_hours_per_yr': [0, 100],
  'design.genset.spinning_reserve_fraction': [0, 0.5], // legacy alias of assumptions.genset.spinning_reserve_fraction (V2-15)
  'design.genset.nfpa110_class': [0, 720],
  'design.dispatch.export_cap_kw': [0, 100000],
  // assumptions
  'assumptions.horizon_years': [1, 40],
  'assumptions.discount_rate': [0, 0.2],
  'assumptions.tax_rate': [0, 0.6],
  'assumptions.escalation.electricity': [-0.05, 0.2],
  'assumptions.escalation.om': [-0.05, 0.2],
  'assumptions.escalation.fuel': [-0.05, 0.2],
  'assumptions.degradation.pv_per_yr': [0, 0.05],
  'assumptions.degradation.bess_calendar_per_yr': [0, 0.1],
  'assumptions.degradation.bess_cycle_per_fec': [0, 0.001],
  'assumptions.degradation.bess_replace_soh': [0.5, 1],
  'assumptions.pv_density_kwdc_per_m2': [0.05, 0.4],
  'assumptions.capex.pv_roof_usd_per_wdc': [0, 10],
  'assumptions.capex.pv_carport_adder_usd_per_wdc': [0, 5],
  'assumptions.capex.bess_usd_per_kwh': [0, 5000],
  'assumptions.capex.genset_usd_per_kw': [0, 10000],
  'assumptions.capex.controls_fraction': [0, 1],
  'assumptions.capex.controls_min_usd': [0, 100000000],
  'assumptions.capex.bess_fire_fraction': [0, 0.5],
  'assumptions.capex.bess_fire_fraction_outdoor': [0, 0.5],
  'assumptions.capex.interconnection_usd': [0, 100000000], // v3.1, optional; same ceiling as controls_min_usd
  'assumptions.om.pv_usd_per_kwdc_yr': [0, 500],
  'assumptions.om.bess_fraction_capex_yr': [0, 0.2],
  'assumptions.om.genset_usd_per_kw_yr': [0, 1000],
  'assumptions.om.genset_usd_per_kwh': [0, 10],
  'assumptions.replacements.inverter_year': [1, 40],
  'assumptions.replacements.inverter_usd_per_wac': [0, 5],
  'assumptions.fuel.diesel_usd_per_gal': [0, 50],
  'assumptions.fuel.natural_gas_usd_per_gal_equiv': [0, 50],
  'assumptions.resilience_value.usd_per_kwh_unserved': [0, 1000],
  'assumptions.emissions.diesel_kg_co2_per_gal': [0, 50],
  'assumptions.pricing.markup': [0, 0.4],
  'assumptions.genset.spinning_reserve_fraction': [0, 0.5], // V2-15; 0 disables the islanded reserve rule
};

export const BOUNDS = Object.freeze(
  Object.fromEntries(Object.entries(B).map(([k, [min, max]]) => [k, Object.freeze({ min, max })])),
);

/**
 * Expected unit of every Quantity field. A Quantity with another unit is rejected (UNIT_MISMATCH).
 * `null: true` marks a field that may be null (no default Quantity).
 * Order is the order of defaults.js and of Result.provenance (ADR 0002 section 4).
 */
const QU = [
  ['design.pv.dc_ac_ratio', 'ratio'],
  ['design.pv.system_loss', 'fraction'],
  ['design.pv.inverter_eff', 'fraction'],
  ['design.bess.rte_ac', 'fraction'],
  ['design.bess.soc_min', 'fraction'],
  ['design.bess.soc_max', 'fraction'],
  ['design.bess.resilience_soc_floor', 'fraction', { null: true }],
  ['design.bess.aux_fraction', 'fraction'],
  ['design.genset.f0_gal_per_h_per_kw', 'gal/h/kW'],
  ['design.genset.f1_gal_per_kwh', 'gal/kWh'],
  ['design.genset.min_load_ratio', 'fraction'],
  ['design.genset.test_hours_per_yr', 'h/yr'],
  // Legacy (pre-V2-15) location: optional, accepted and validated when present, used only when
  // assumptions.genset.spinning_reserve_fraction is absent. `null: true` = no default Quantity in the design.
  ['design.genset.spinning_reserve_fraction', 'fraction', { null: true }],
  ['assumptions.horizon_years', 'yr', { int: true }],
  ['assumptions.discount_rate', 'fraction'],
  ['assumptions.tax_rate', 'fraction'],
  ['assumptions.escalation.electricity', 'fraction/yr'],
  ['assumptions.escalation.om', 'fraction/yr'],
  ['assumptions.escalation.fuel', 'fraction/yr'],
  ['assumptions.degradation.pv_per_yr', 'fraction/yr'],
  ['assumptions.degradation.bess_calendar_per_yr', 'fraction/yr'],
  ['assumptions.degradation.bess_cycle_per_fec', 'fraction/FEC'],
  ['assumptions.degradation.bess_replace_soh', 'fraction'],
  ['assumptions.pv_density_kwdc_per_m2', 'kWdc/m2'],
  ['assumptions.capex.pv_roof_usd_per_wdc', 'USD/Wdc'],
  ['assumptions.capex.pv_carport_adder_usd_per_wdc', 'USD/Wdc'],
  ['assumptions.capex.bess_usd_per_kwh', 'USD/kWh'],
  ['assumptions.capex.genset_usd_per_kw', 'USD/kW'],
  ['assumptions.capex.controls_fraction', 'fraction'],
  ['assumptions.capex.controls_min_usd', 'USD'],
  ['assumptions.capex.bess_fire_fraction', 'fraction'],
  ['assumptions.capex.bess_fire_fraction_outdoor', 'fraction'],
  ['assumptions.capex.interconnection_usd', 'USD'],
  ['assumptions.om.pv_usd_per_kwdc_yr', 'USD/kWdc-yr'],
  ['assumptions.om.bess_fraction_capex_yr', 'fraction-of-capex/yr'],
  ['assumptions.om.genset_usd_per_kw_yr', 'USD/kW-yr'],
  ['assumptions.om.genset_usd_per_kwh', 'USD/kWh'],
  ['assumptions.replacements.inverter_year', 'year-index', { int: true }],
  ['assumptions.replacements.inverter_usd_per_wac', 'USD/Wac'],
  ['assumptions.fuel.diesel_usd_per_gal', 'USD/gal'],
  ['assumptions.fuel.natural_gas_usd_per_gal_equiv', 'USD/gal'],
  ['assumptions.resilience_value.usd_per_kwh_unserved', 'USD/kWh-unserved'],
  ['assumptions.emissions.diesel_kg_co2_per_gal', 'kg/gal'],
  ['assumptions.pricing.markup', 'fraction'],
  ['assumptions.genset.spinning_reserve_fraction', 'fraction'],
];

/** path -> { unit, null, int } for every Quantity field, in defaults/provenance order. */
const OPTIONAL_ASSUMPTION_QUANTITY = 'assumptions.capex.bess_fire_fraction_outdoor';
// V2-15: optional (back-compat); absent means the default (DEFAULT_SPINNING_RESERVE_FRACTION in defaults.js).
const OPTIONAL_SPINNING_RESERVE = 'assumptions.genset.spinning_reserve_fraction';
// v3.1: optional (back-compat); absent means 0 (finance.js FINANCE_MODULE_DEFAULTS.interconnection_usd).
const OPTIONAL_INTERCONNECTION = 'assumptions.capex.interconnection_usd';
/** v3.1: allowed MACRS recovery periods for assumptions.macrs.non_energy_class_years (IRS Pub. 946 Table A-1). */
export const MACRS_NON_ENERGY_CLASSES = Object.freeze([5, 7, 15]);
const OUTDOOR_FIRE_DEFAULT = Object.freeze({ value: 0.03, unit: 'fraction', source: 'user', note: 'V: low end of the docs/07 §7.1 3 to 8 % range (itself V). Filled by normalizeAssumptions when absent. Replace with a vendor or fire-protection-engineer quote.' });

export const QUANTITY_FIELDS = Object.freeze(
  Object.fromEntries(QU.map(([path, unit, o]) => [path, Object.freeze({ unit, null: !!(o && o.null), int: !!(o && o.int) })])),
);

// ---------------------------------------------------------------------------
// Quantity helpers (ADR 0002 section 0.3)
// ---------------------------------------------------------------------------

/**
 * Build a Quantity. Throws EngineError on an unknown unit, a bad source or a non-primitive value.
 * @returns {{ value: number|string|boolean|null, unit: string, source: string, note?: string }}
 */
export function q(value, unit, source, note) {
  if (!UNITS.includes(unit)) {
    throw new EngineError('UNKNOWN_UNIT', 'quantity.unit', `Unknown unit "${String(unit).slice(0, 40)}".`);
  }
  if (typeof source !== 'string' || !SOURCE_PATTERN.test(source)) {
    throw new EngineError('BAD_SOURCE', 'quantity.source', `Source must be "S##", "user" or "quote" (got "${String(source).slice(0, 40)}").`);
  }
  const t = typeof value;
  if (!(value === null || t === 'string' || t === 'boolean' || (t === 'number' && Number.isFinite(value)))) {
    throw new EngineError('TYPE', 'quantity.value', 'Quantity value must be a finite number, string, boolean or null.');
  }
  const out = { value, unit, source };
  if (note !== undefined) out.note = note;
  return out;
}

export function isQuantity(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x) &&
    Object.prototype.hasOwnProperty.call(x, 'value') &&
    Object.prototype.hasOwnProperty.call(x, 'unit') &&
    Object.prototype.hasOwnProperty.call(x, 'source');
}

/** Unwrap a Quantity; plain values pass through. */
export function val(qOrNumber) {
  return isQuantity(qOrNumber) ? qOrNumber.value : qOrNumber;
}

/**
 * Deep copy of `obj` with every Quantity replaced by its value (engine/index.js composition, ADR 0002 section 3.12 step 2).
 * Typed arrays become plain number[]. Key order is preserved.
 */
export function unwrapQuantities(obj) {
  if (isQuantity(obj)) return obj.value;
  if (Array.isArray(obj)) return obj.map(unwrapQuantities);
  if (ArrayBuffer.isView(obj)) return Array.from(obj);
  if (obj !== null && typeof obj === 'object') {
    const out = {};
    for (const k of Object.keys(obj)) out[k] = unwrapQuantities(obj[k]);
    return out;
  }
  return obj;
}

/**
 * Flatten every Quantity under `obj` to { key, value, unit, source, note? } in key order, with keys prefixed by `prefix`
 * (for example 'assumptions'). Used to build Result.provenance in a fixed order.
 */
export function collectQuantities(obj, prefix = '') {
  const out = [];
  const walk = (o, path) => {
    if (isQuantity(o)) {
      const e = { key: path, value: o.value, unit: o.unit, source: o.source };
      if (o.note !== undefined) e.note = o.note;
      out.push(e);
    } else if (o !== null && typeof o === 'object' && !Array.isArray(o) && !ArrayBuffer.isView(o)) {
      for (const k of Object.keys(o)) walk(o[k], path ? `${path}.${k}` : k);
    }
  };
  walk(obj, prefix);
  return out;
}

// ---------------------------------------------------------------------------
// Low-level checkers
// ---------------------------------------------------------------------------

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x);
const isArr = (x) => Array.isArray(x) || ArrayBuffer.isView(x);
const SLUG = /^[a-z0-9-]{1,64}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function boundOf(path) {
  return BOUNDS[path];
}

function show(v) {
  if (typeof v === 'number') return Number.isNaN(v) ? 'NaN' : String(v);
  if (typeof v === 'string') return JSON.stringify(v.length > 40 ? v.slice(0, 40) + '...' : v);
  if (v === undefined) return 'undefined';
  return typeof v === 'object' && v !== null ? 'an object' : String(v);
}

/** Check a plain number against BOUNDS[boundPath]. Pushes at most one error. Returns true when valid. */
function num(errors, v, path, { boundPath = path, int = false, label } = {}) {
  const name = label || path;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    errors.push(vErr('TYPE', path, `${name} must be a finite number (got ${show(v)}); NaN, Infinity and text are rejected.`, { value: typeof v === 'number' ? String(v) : undefined }));
    return false;
  }
  const b = boundOf(boundPath);
  if (b && (v < b.min || v > b.max)) {
    errors.push(vErr('OUT_OF_RANGE', path, `${name} must be between ${b.min} and ${b.max} (got ${v}).`, { bound: { min: b.min, max: b.max }, value: v }));
    return false;
  }
  if (int && !Number.isInteger(v)) {
    errors.push(vErr('TYPE', path, `${name} must be a whole number (got ${v}).`, { value: v }));
    return false;
  }
  return true;
}

function req(errors, parent, key, path) {
  const v = parent[key];
  if (v === undefined || v === null) {
    errors.push(vErr('REQUIRED', path, `${path} is required.`));
    return undefined;
  }
  return v;
}

function bool(errors, v, path) {
  if (typeof v !== 'boolean') {
    errors.push(vErr('TYPE', path, `${path} must be true or false (got ${show(v)}).`));
    return false;
  }
  return true;
}

function oneOf(errors, v, path, list) {
  if (!list.includes(v)) {
    errors.push(vErr('OUT_OF_RANGE', path, `${path} must be one of ${list.join(', ')} (got ${show(v)}).`, { value: typeof v === 'string' ? v.slice(0, 40) : undefined }));
    return false;
  }
  return true;
}

function text(errors, v, path, { required = true } = {}) {
  if (typeof v !== 'string') {
    errors.push(vErr('TYPE', path, `${path} must be text (got ${show(v)}).`));
    return false;
  }
  const n = v.trim().length;
  if ((required && n < 1) || n > TEXT_MAX_CHARS) {
    errors.push(vErr('OUT_OF_RANGE', path, `${path} must be 1 to ${TEXT_MAX_CHARS} characters (got ${n}).`, { bound: { min: required ? 1 : 0, max: TEXT_MAX_CHARS }, value: n }));
    return false;
  }
  return true;
}

function series(errors, v, path, boundPath) {
  if (!isArr(v)) {
    errors.push(vErr('TYPE', path, `${path} must be an array of ${HOURS_PER_YEAR} numbers.`));
    return false;
  }
  if (v.length !== HOURS_PER_YEAR) {
    errors.push(vErr('LENGTH', path, `${path} must have exactly ${HOURS_PER_YEAR} hourly values (got ${v.length}).`, { value: v.length }));
    return false;
  }
  const b = boundOf(boundPath);
  for (let i = 0; i < HOURS_PER_YEAR; i += 1) {
    const x = v[i];
    if (typeof x !== 'number' || !Number.isFinite(x)) {
      errors.push(vErr('TYPE', `${path}[${i}]`, `${path} value at hour index ${i} (row ${i + 1}) must be a finite number (got ${show(x)}).`, { row: i + 1 }));
      return false;
    }
    if (x < b.min || x > b.max) {
      errors.push(vErr('OUT_OF_RANGE', `${path}[${i}]`, `${path} value at hour index ${i} (row ${i + 1}) must be between ${b.min} and ${b.max} (got ${x}).`, { row: i + 1, bound: { min: b.min, max: b.max }, value: x }));
      return false;
    }
  }
  return true;
}

/** Grace F-09: optional certifications[] (array of short text labels, at most CERTIFICATIONS_MAX). */
function certifications(errors, v, path) {
  if (v === undefined || v === null) return true;
  if (!Array.isArray(v)) {
    errors.push(vErr('TYPE', path, `${path} must be an array of text labels (for example "UL 9540").`));
    return false;
  }
  if (v.length > CERTIFICATIONS_MAX) {
    errors.push(vErr('LENGTH', path, `${path} may hold at most ${CERTIFICATIONS_MAX} entries (got ${v.length}).`, { bound: { min: 0, max: CERTIFICATIONS_MAX }, value: v.length }));
    return false;
  }
  for (let i = 0; i < v.length; i += 1) {
    const c = v[i];
    if (typeof c !== 'string' || c.trim().length < 1 || c.length > CERTIFICATION_MAX_CHARS) {
      errors.push(vErr('TYPE', `${path}[${i}]`, `${path}[${i}] must be text of 1 to ${CERTIFICATION_MAX_CHARS} characters.`));
      return false;
    }
  }
  return true;
}

function isoDate(errors, v, path) {
  if (typeof v !== 'string') {
    errors.push(vErr('TYPE', path, `${path} must be a date "YYYY-MM-DD" or null (got ${show(v)}).`));
    return false;
  }
  const m = ISO_DATE.exec(v);
  let ok = false;
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dim = mo === 2 && isLeapYear(y) ? 29 : DIM[mo - 1];
    ok = mo >= 1 && mo <= 12 && d >= 1 && d <= dim && y >= 2000 && y <= 2100;
  }
  if (!ok) {
    errors.push(vErr('TYPE', path, `${path} must be a real calendar date "YYYY-MM-DD" between 2000 and 2100 (got ${show(v)}).`));
    return false;
  }
  return true;
}

/** Walk `root` by a dotted path with the leading segment (site/design/assumptions) removed. */
function at(root, path) {
  const parts = path.split('.').slice(1);
  let cur = root;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = cur[p];
  }
  return cur;
}

function quantity(errors, root, path) {
  const spec = QUANTITY_FIELDS[path];
  const v = at(root, path);
  if (v === undefined || v === null) {
    if (spec.null && v === null) return null;
    errors.push(vErr('REQUIRED', path, `${path} is required and must be a Quantity {value, unit, source}.`));
    return undefined;
  }
  if (!isQuantity(v)) {
    errors.push(vErr('TYPE', path, `${path} must be a Quantity {value, unit, source}, not a bare ${typeof v}.`));
    return undefined;
  }
  if (!UNITS.includes(v.unit)) {
    errors.push(vErr('UNKNOWN_UNIT', `${path}.unit`, `${path} has unknown unit ${show(v.unit)}; allowed units are listed in UNITS.`));
    return undefined;
  }
  if (v.unit !== spec.unit) {
    errors.push(vErr('UNIT_MISMATCH', `${path}.unit`, `${path} must use unit "${spec.unit}" (got "${v.unit}"). Fractions are 0 to 1, never percent.`));
    return undefined;
  }
  if (typeof v.source !== 'string' || !SOURCE_PATTERN.test(v.source)) {
    errors.push(vErr('BAD_SOURCE', `${path}.source`, `${path} source must be "S##", "user" or "quote" (got ${show(v.source)}).`));
    return undefined;
  }
  if (!num(errors, v.value, `${path}.value`, { boundPath: path, int: spec.int, label: path })) return undefined;
  return v.value;
}

// ---------------------------------------------------------------------------
// Tariff (structural check; deep period semantics belong to tariff.js validateTariff)
// ---------------------------------------------------------------------------

function validateTariffShape(errors, t, base) {
  if (!isObj(t)) {
    errors.push(vErr('REQUIRED', base, `${base} is required (tariff/1 object).`));
    return;
  }
  if (t.schema_version !== SCHEMA_VERSIONS.tariff) {
    errors.push(vErr('SCHEMA_VERSION', `${base}.schema_version`, `${base}.schema_version must be "${SCHEMA_VERSIONS.tariff}" (got ${show(t.schema_version)}).`));
  }
  text(errors, t.name, `${base}.name`);
  bool(errors, t.illustrative, `${base}.illustrative`);
  if (t.currency !== 'USD') errors.push(vErr('OUT_OF_RANGE', `${base}.currency`, `${base}.currency must be "USD" in v1.`));
  num(errors, t.fixed_monthly, `${base}.fixed_monthly`, { boundPath: 'site.tariff.fixed_monthly' });
  num(errors, t.escalation_pct_yr, `${base}.escalation_pct_yr`, { boundPath: 'site.tariff.escalation_pct_yr' });
  text(errors, t.time_basis, `${base}.time_basis`);

  const ids = [];
  if (!Array.isArray(t.energy_periods) || t.energy_periods.length < 1 || t.energy_periods.length > 24) {
    errors.push(vErr('LENGTH', `${base}.energy_periods`, `${base}.energy_periods must hold 1 to 24 periods.`));
  } else {
    let defaults = 0;
    t.energy_periods.forEach((p, i) => {
      const pp = `${base}.energy_periods[${i}]`;
      if (!isObj(p)) {
        errors.push(vErr('TYPE', pp, `${pp} must be an object.`));
        return;
      }
      if (typeof p.id !== 'string' || !SLUG.test(p.id.replace(/_/g, '-'))) {
        errors.push(vErr('TYPE', `${pp}.id`, `${pp}.id must be a slug of letters, digits, "_" or "-" (1 to 64 chars).`));
      } else if (ids.includes(p.id)) {
        errors.push(vErr('CONSTRAINT', `${pp}.id`, `${pp}.id "${p.id}" is duplicated.`));
      } else ids.push(p.id);
      num(errors, p.rate_kwh, `${pp}.rate_kwh`, { boundPath: 'site.tariff.energy_periods.rate_kwh' });
      if (p.default === true) {
        defaults += 1;
        if (i !== t.energy_periods.length - 1) {
          errors.push(vErr('CONSTRAINT', pp, `${pp} is the default period and must be last, otherwise later periods can never match (first match wins).`));
        }
      } else {
        if (!Array.isArray(p.months) || p.months.length < 1 || p.months.length > TARIFF_MONTHS_MAX || p.months.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) {
          errors.push(vErr('OUT_OF_RANGE', `${pp}.months`, `${pp}.months must list 1 to ${TARIFF_MONTHS_MAX} month numbers, each 1 to 12.`, { bound: { min: 1, max: 12 } }));
        }
        if (!Array.isArray(p.hours) || p.hours.length < 1 || p.hours.length > TARIFF_HOURS_MAX || p.hours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) {
          errors.push(vErr('OUT_OF_RANGE', `${pp}.hours`, `${pp}.hours must list 1 to ${TARIFF_HOURS_MAX} hour-beginning values, each 0 to 23.`, { bound: { min: 0, max: 23 } }));
        }
        if (p.weekdays_only !== undefined) bool(errors, p.weekdays_only, `${pp}.weekdays_only`);
      }
    });
    if (defaults !== 1) {
      errors.push(vErr('CONSTRAINT', `${base}.energy_periods`, `${base}.energy_periods must contain exactly one {default:true} period (found ${defaults}).`));
    }
  }

  if (!isObj(t.demand)) {
    errors.push(vErr('REQUIRED', `${base}.demand`, `${base}.demand is required.`));
  } else {
    num(errors, t.demand.facility_rate_kw, `${base}.demand.facility_rate_kw`, { boundPath: 'site.tariff.demand.facility_rate_kw' });
    num(errors, t.demand.on_peak_rate_kw, `${base}.demand.on_peak_rate_kw`, { boundPath: 'site.tariff.demand.on_peak_rate_kw' });
    const ops = t.demand.on_peak_period_ids;
    if (!Array.isArray(ops) || ops.some((id) => !ids.includes(id))) {
      errors.push(vErr('CONSTRAINT', `${base}.demand.on_peak_period_ids`, `${base}.demand.on_peak_period_ids must be a list of existing energy period ids.`));
    }
    if (t.demand.ratchet !== null && t.demand.ratchet !== undefined && !isObj(t.demand.ratchet)) {
      errors.push(vErr('TYPE', `${base}.demand.ratchet`, `${base}.demand.ratchet must be null or an object.`));
    }
  }
  if (!isObj(t.export)) {
    errors.push(vErr('REQUIRED', `${base}.export`, `${base}.export is required.`));
  } else {
    oneOf(errors, t.export.mode, `${base}.export.mode`, EXPORT_MODES);
    num(errors, t.export.rate_kwh, `${base}.export.rate_kwh`, { boundPath: 'site.tariff.export.rate_kwh' });
  }
}

// ---------------------------------------------------------------------------
// validateSite (ADR 0002 section 1.2)
// ---------------------------------------------------------------------------

export function validateSite(site) {
  const errors = [];
  if (!isObj(site)) {
    return { ok: false, errors: [vErr('TYPE', 'site', 'site must be an object.')] };
  }
  if (site.schema_version !== SCHEMA_VERSIONS.site) {
    errors.push(vErr('SCHEMA_VERSION', 'site.schema_version', `site.schema_version must be "${SCHEMA_VERSIONS.site}" (got ${show(site.schema_version)}).`));
  }
  if (typeof site.id !== 'string' || !SLUG.test(site.id)) {
    errors.push(vErr('TYPE', 'site.id', 'site.id must be a slug of lowercase letters, digits and "-" (1 to 64 chars).'));
  }
  text(errors, site.name, 'site.name');
  bool(errors, site.synthetic, 'site.synthetic');

  // location
  const loc = req(errors, site, 'location', 'site.location');
  if (isObj(loc)) {
    num(errors, loc.lat_deg, 'site.location.lat_deg');
    num(errors, loc.lon_deg, 'site.location.lon_deg');
    num(errors, loc.utc_offset_h, 'site.location.utc_offset_h', { int: true });
    if (typeof loc.egrid_subregion !== 'string' || loc.egrid_subregion.trim() === '') {
      errors.push(vErr('EGRID_SUBREGION_REQUIRED', 'site.location.egrid_subregion', 'site.location.egrid_subregion is required (an eGRID subregion acronym such as FRCC).'));
    } else if (!/^[A-Z]{4}$/.test(loc.egrid_subregion)) {
      errors.push(vErr('TYPE', 'site.location.egrid_subregion', 'site.location.egrid_subregion must be a 4-letter eGRID subregion acronym (for example FRCC).'));
    }
  } else if (loc !== undefined) errors.push(vErr('TYPE', 'site.location', 'site.location must be an object.'));

  // building
  const bld = req(errors, site, 'building', 'site.building');
  if (isObj(bld)) {
    oneOf(errors, bld.type, 'site.building.type', BUILDING_TYPES);
    num(errors, bld.floor_area_m2, 'site.building.floor_area_m2');
  } else if (bld !== undefined) errors.push(vErr('TYPE', 'site.building', 'site.building must be an object.'));

  num(errors, site.roof_area_m2, 'site.roof_area_m2');
  num(errors, site.carport_spaces, 'site.carport_spaces', { int: true });

  // load
  const load = req(errors, site, 'load', 'site.load');
  if (isObj(load)) {
    if (load.tier === 'L3' || load.tier === 'L4') {
      errors.push(vErr('TIER_NOT_SUPPORTED', 'site.load.tier', `site.load.tier ${load.tier} (monthly bills or building type only) is not supported in v1; supply an hourly 8,760-value profile (REQ-NEG-02).`));
    } else oneOf(errors, load.tier, 'site.load.tier', LOAD_TIERS_V1);
    if (num(errors, load.year, 'site.load.year', { int: true }) && isLeapYear(load.year)) {
      errors.push(vErr('CONSTRAINT', 'site.load.year', `site.load.year must be a non-leap year (got ${load.year}); the model has exactly 8,760 hours.`, { value: load.year }));
    }
    text(errors, load.source_label, 'site.load.source_label');
    series(errors, load.hourly_kw, 'site.load.hourly_kw', 'site.load.hourly_kw');
  } else if (load !== undefined) errors.push(vErr('TYPE', 'site.load', 'site.load must be an object.'));

  // critical
  const crit = site.critical;
  if (!isObj(crit) || !CRITICAL_MODES.includes(crit.mode)) {
    errors.push(vErr('CRITICAL_LOAD_REQUIRED', 'site.critical.mode', `site.critical.mode is required and must be one of ${CRITICAL_MODES.join(', ')}.`));
  } else if (crit.mode === 'percent') {
    const p = crit.percent;
    if (!isQuantity(p)) {
      errors.push(vErr('CRITICAL_LOAD_REQUIRED', 'site.critical.percent', 'site.critical.percent is required in mode "percent" as a Quantity {value, unit:"fraction", source}.'));
    } else {
      if (p.unit !== 'fraction') errors.push(vErr('UNIT_MISMATCH', 'site.critical.percent.unit', 'site.critical.percent must use unit "fraction" (0 to 1, never percent).'));
      else if (typeof p.source !== 'string' || !SOURCE_PATTERN.test(p.source)) errors.push(vErr('BAD_SOURCE', 'site.critical.percent.source', 'site.critical.percent source must be "S##", "user" or "quote".'));
      else num(errors, p.value, 'site.critical.percent.value', { boundPath: 'site.critical.percent' });
    }
  } else if (crit.mode === 'flat_kw') {
    if (crit.flat_kw === null || crit.flat_kw === undefined) {
      errors.push(vErr('CRITICAL_LOAD_REQUIRED', 'site.critical.flat_kw', 'site.critical.flat_kw is required in mode "flat_kw".'));
    } else num(errors, crit.flat_kw, 'site.critical.flat_kw');
  } else if (crit.hourly_kw === null || crit.hourly_kw === undefined) {
    errors.push(vErr('CRITICAL_LOAD_REQUIRED', 'site.critical.hourly_kw', 'site.critical.hourly_kw is required in mode "series".'));
  } else series(errors, crit.hourly_kw, 'site.critical.hourly_kw', 'site.critical.hourly_kw');

  // tariff
  validateTariffShape(errors, site.tariff, 'site.tariff');

  // existing genset
  const g = site.existing_genset;
  if (g !== null && g !== undefined) {
    if (!isObj(g)) errors.push(vErr('TYPE', 'site.existing_genset', 'site.existing_genset must be null or an object.'));
    else {
      if (num(errors, g.rated_kw, 'site.existing_genset.rated_kw') && g.rated_kw <= 0) {
        errors.push(vErr('OUT_OF_RANGE', 'site.existing_genset.rated_kw', 'site.existing_genset.rated_kw must be greater than 0 (use null for no genset).', { bound: { min: 0, max: 5000 }, value: g.rated_kw }));
      }
      if (g.tank_gal === undefined || g.tank_gal === null || (typeof g.tank_gal === 'number' && g.tank_gal <= 0)) {
        errors.push(vErr('GENSET_TANK_REQUIRED', 'site.existing_genset.tank_gal', 'site.existing_genset.tank_gal is required and must be greater than 0 (a genset cannot have unlimited fuel).'));
      } else num(errors, g.tank_gal, 'site.existing_genset.tank_gal');
      oneOf(errors, g.fuel, 'site.existing_genset.fuel', FUELS);
      oneOf(errors, g.permit_class, 'site.existing_genset.permit_class', PERMIT_CLASSES);
      num(errors, g.install_year, 'site.existing_genset.install_year', { int: true });
    }
  }

  // resilience goal
  const rg = req(errors, site, 'resilience_goal', 'site.resilience_goal');
  if (isObj(rg)) {
    num(errors, rg.duration_h, 'site.resilience_goal.duration_h', { int: true });
    num(errors, rg.min_fraction_survived, 'site.resilience_goal.min_fraction_survived');
  } else if (rg !== undefined) errors.push(vErr('TYPE', 'site.resilience_goal', 'site.resilience_goal must be an object.'));

  // pv
  const pv = req(errors, site, 'pv', 'site.pv');
  if (isObj(pv)) {
    if (typeof pv.profile_id !== 'string' || !SLUG.test(pv.profile_id)) errors.push(vErr('TYPE', 'site.pv.profile_id', 'site.pv.profile_id must be a slug (for example "fl-tampa-tmy").'));
    bool(errors, pv.live_requested, 'site.pv.live_requested');
    if (pv.profile !== null && pv.profile !== undefined) {
      if (!isObj(pv.profile)) errors.push(vErr('TYPE', 'site.pv.profile', 'site.pv.profile must be null or a PvProfile object.'));
      else if (!isArr(pv.profile.dc_kwh_per_kwdc) || pv.profile.dc_kwh_per_kwdc.length !== HOURS_PER_YEAR) {
        errors.push(vErr('LENGTH', 'site.pv.profile.dc_kwh_per_kwdc', `site.pv.profile.dc_kwh_per_kwdc must have exactly ${HOURS_PER_YEAR} values.`));
      } else {
        // Zed F3: every hourly value finite and within 0 to 1.3 kWh/kWdc (first offending row is reported)
        series(errors, pv.profile.dc_kwh_per_kwdc, 'site.pv.profile.dc_kwh_per_kwdc', 'site.pv.profile.dc_kwh_per_kwdc');
      }
    }
  } else if (pv !== undefined) errors.push(vErr('TYPE', 'site.pv', 'site.pv must be an object.'));

  return errors.length ? { ok: false, errors } : { ok: true };
}

// ---------------------------------------------------------------------------
// validateDesign (ADR 0002 section 1.4)
// ---------------------------------------------------------------------------

/**
 * @param {object} design
 * @param {object} [site] lets the validator check the roof limit and critical-load presence
 * @param {object} [assumptions] optional third argument: supplies pv_density for the roof limit
 *   (falls back to PV_DENSITY_FALLBACK_KWDC_PER_M2). Additive to the ADR signature.
 */
export function validateDesign(design, site, assumptions) {
  const errors = [];
  if (!isObj(design)) return { ok: false, errors: [vErr('TYPE', 'design', 'design must be an object.')] };
  if (design.schema_version !== SCHEMA_VERSIONS.design) {
    errors.push(vErr('SCHEMA_VERSION', 'design.schema_version', `design.schema_version must be "${SCHEMA_VERSIONS.design}" (got ${show(design.schema_version)}).`));
  }

  // PV
  const pv = req(errors, design, 'pv', 'design.pv');
  let pvKw = 0;
  if (isObj(pv)) {
    if (num(errors, pv.kwdc, 'design.pv.kwdc')) pvKw = pv.kwdc;
    oneOf(errors, pv.mount, 'design.pv.mount', PV_MOUNTS);
    for (const k of ['dc_ac_ratio', 'system_loss', 'inverter_eff']) quantity(errors, design, `design.pv.${k}`);
    certifications(errors, pv.certifications, 'design.pv.certifications');
  } else if (pv !== undefined) errors.push(vErr('TYPE', 'design.pv', 'design.pv must be an object.'));

  // BESS
  const bess = req(errors, design, 'bess', 'design.bess');
  let bessKw = 0;
  if (isObj(bess)) {
    const okKw = num(errors, bess.kw, 'design.bess.kw');
    const okU = num(errors, bess.kwh_usable, 'design.bess.kwh_usable');
    const okN = num(errors, bess.kwh_nameplate, 'design.bess.kwh_nameplate');
    if (okKw) bessKw = bess.kw;
    if (okKw && okU && okN) {
      if (bess.kwh_usable > bess.kwh_nameplate) {
        errors.push(vErr('CONSTRAINT', 'design.bess.kwh_usable', `design.bess.kwh_usable (${bess.kwh_usable}) must not exceed kwh_nameplate (${bess.kwh_nameplate}) (REQ-NEG-07).`, { value: bess.kwh_usable }));
      }
      if (bess.kw > 0 && (bess.kwh_usable <= 0 || bess.kwh_nameplate <= 0)) {
        errors.push(vErr('REQUIRED', 'design.bess.kwh_usable', 'design.bess.kwh_usable and kwh_nameplate are both required (greater than 0) when design.bess.kw is greater than 0.'));
      }
      if (bess.kw === 0 && (bess.kwh_usable !== 0 || bess.kwh_nameplate !== 0)) {
        errors.push(vErr('CONSTRAINT', 'design.bess.kw', 'design.bess.kw is 0 (no battery), so kwh_usable and kwh_nameplate must also be 0.'));
      }
    }
    oneOf(errors, bess.siting, 'design.bess.siting', BESS_SITINGS);
    if (bess.grid_forming !== undefined) bool(errors, bess.grid_forming, 'design.bess.grid_forming');
    certifications(errors, bess.certifications, 'design.bess.certifications');
    for (const k of ['rte_ac', 'soc_min', 'soc_max', 'resilience_soc_floor', 'aux_fraction']) quantity(errors, design, `design.bess.${k}`);
    const smin = val(bess.soc_min);
    const smax = val(bess.soc_max);
    const floor = val(bess.resilience_soc_floor);
    if (typeof smin === 'number' && typeof smax === 'number' && smin >= smax) {
      errors.push(vErr('CONSTRAINT', 'design.bess.soc_min', `design.bess.soc_min (${smin}) must be below soc_max (${smax}).`));
    }
    if (typeof floor === 'number' && typeof smin === 'number' && typeof smax === 'number' && (floor < smin || floor > smax)) {
      errors.push(vErr('CONSTRAINT', 'design.bess.resilience_soc_floor', `design.bess.resilience_soc_floor (${floor}) must lie between soc_min (${smin}) and soc_max (${smax}).`));
    }
  } else if (bess !== undefined) errors.push(vErr('TYPE', 'design.bess', 'design.bess must be an object.'));

  // genset
  const gs = req(errors, design, 'genset', 'design.genset');
  let gsKw = 0;
  if (isObj(gs)) {
    oneOf(errors, gs.source, 'design.genset.source', GENSET_SOURCES);
    const okR = num(errors, gs.rated_kw, 'design.genset.rated_kw');
    if (okR) gsKw = gs.rated_kw;
    if (gs.tank_gal === undefined || gs.tank_gal === null) {
      errors.push(vErr('GENSET_TANK_REQUIRED', 'design.genset.tank_gal', 'design.genset.tank_gal is required (0 when there is no genset).'));
    } else if (num(errors, gs.tank_gal, 'design.genset.tank_gal') && okR && gs.rated_kw > 0 && gs.tank_gal <= 0) {
      errors.push(vErr('GENSET_TANK_REQUIRED', 'design.genset.tank_gal', 'design.genset.tank_gal must be greater than 0 when a genset is present; fuel is never unlimited (REQ-ENG-07 AC4).'));
    }
    oneOf(errors, gs.fuel, 'design.genset.fuel', FUELS);
    oneOf(errors, gs.dispatch_mode, 'design.genset.dispatch_mode', DISPATCH_MODES);
    bool(errors, gs.permit_non_emergency_tier4, 'design.genset.permit_non_emergency_tier4');
    certifications(errors, gs.certifications, 'design.genset.certifications');
    if (gs.nfpa110_level !== undefined && gs.nfpa110_level !== null) oneOf(errors, gs.nfpa110_level, 'design.genset.nfpa110_level', NFPA110_LEVELS);
    if (gs.nfpa110_class !== undefined && gs.nfpa110_class !== null) num(errors, gs.nfpa110_class, 'design.genset.nfpa110_class');
    for (const k of ['f0_gal_per_h_per_kw', 'f1_gal_per_kwh', 'min_load_ratio', 'test_hours_per_yr']) quantity(errors, design, `design.genset.${k}`);
    // Legacy optional field (V2-15 moved it to assumptions.genset); validated only when present.
    if (gs.spinning_reserve_fraction !== undefined) quantity(errors, design, 'design.genset.spinning_reserve_fraction');
    if (okR) {
      if (gs.source === 'none' && gs.rated_kw > 0) errors.push(vErr('CONSTRAINT', 'design.genset.source', 'design.genset.source is "none" but rated_kw is greater than 0.'));
      if ((gs.source === 'existing' || gs.source === 'new') && gs.rated_kw <= 0) errors.push(vErr('CONSTRAINT', 'design.genset.rated_kw', `design.genset.rated_kw must be greater than 0 when source is "${gs.source}".`));
    }
    if (gs.dispatch_mode === 'economic' && gs.permit_non_emergency_tier4 !== true) {
      errors.push(vErr('CONSTRAINT', 'design.genset.dispatch_mode', 'Economic genset dispatch requires permit_non_emergency_tier4 = true; an emergency-permitted genset must not run for economics (REQ-NEG-06).'));
    }
    if (isObj(site) && gs.source === 'existing' && !isObj(site.existing_genset)) {
      errors.push(vErr('CONSTRAINT', 'design.genset.source', 'design.genset.source is "existing" but the site has no existing_genset.'));
    }
  } else if (gs !== undefined) errors.push(vErr('TYPE', 'design.genset', 'design.genset must be an object.'));

  if (design.transition !== undefined) oneOf(errors, design.transition, 'design.transition', TRANSITIONS);

  // dispatch
  const d = req(errors, design, 'dispatch', 'design.dispatch');
  if (isObj(d)) {
    oneOf(errors, d.islanded_strategy, 'design.dispatch.islanded_strategy', ISLAND_STRATEGIES);
    bool(errors, d.peak_shaving, 'design.dispatch.peak_shaving');
    bool(errors, d.allow_export, 'design.dispatch.allow_export');
    if (d.export_cap_kw !== null && d.export_cap_kw !== undefined) num(errors, d.export_cap_kw, 'design.dispatch.export_cap_kw');
  } else if (d !== undefined) errors.push(vErr('TYPE', 'design.dispatch', 'design.dispatch must be an object.'));

  // cross-checks against the site
  if (isObj(site)) {
    if (pvKw > 0 && isObj(pv)) {
      if (pv.mount === 'roof' && typeof site.roof_area_m2 === 'number') {
        const dens = assumptions && isObj(assumptions) && isQuantity(assumptions.pv_density_kwdc_per_m2) && typeof assumptions.pv_density_kwdc_per_m2.value === 'number'
          ? assumptions.pv_density_kwdc_per_m2.value : PV_DENSITY_FALLBACK_KWDC_PER_M2;
        const limit = site.roof_area_m2 * dens;
        if (pvKw > limit) {
          errors.push(vErr('CONSTRAINT', 'design.pv.kwdc', `design.pv.kwdc (${pvKw}) exceeds the roof limit of ${limit} kWdc (roof_area_m2 ${site.roof_area_m2} x ${dens} kWdc/m2).`, { bound: { min: 0, max: limit }, value: pvKw }));
        }
      }
      if (pv.mount === 'carport' && !(site.carport_spaces > 0)) {
        errors.push(vErr('CONSTRAINT', 'design.pv.mount', 'design.pv.mount is "carport" but the site has no carport spaces.'));
      }
    }
    if ((bessKw > 0 || gsKw > 0) && !(isObj(site.critical) && CRITICAL_MODES.includes(site.critical.mode))) {
      errors.push(vErr('CRITICAL_LOAD_REQUIRED', 'site.critical.mode', 'A critical load must be defined before a battery or genset can be sized for resilience.'));
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

// ---------------------------------------------------------------------------
// validateAssumptions (ADR 0002 section 1.5)
// ---------------------------------------------------------------------------

export function validateAssumptions(a) {
  const errors = [];
  if (!isObj(a)) return { ok: false, errors: [vErr('TYPE', 'assumptions', 'assumptions must be an object.')] };
  if (a.schema_version !== SCHEMA_VERSIONS.assumptions) {
    errors.push(vErr('SCHEMA_VERSION', 'assumptions.schema_version', `assumptions.schema_version must be "${SCHEMA_VERSIONS.assumptions}" (got ${show(a.schema_version)}).`));
  }
  for (const path of Object.keys(QUANTITY_FIELDS)) {
    if (!path.startsWith('assumptions.')) continue;
    // Back-compat: the outdoor fire fraction is optional (older files lack it); checked only when present.
    if (path === OPTIONAL_ASSUMPTION_QUANTITY && (a.capex === undefined || !isObj(a.capex) || a.capex.bess_fire_fraction_outdoor == null)) continue;
    if (path === OPTIONAL_SPINNING_RESERVE && (!isObj(a.genset) || a.genset.spinning_reserve_fraction == null)) continue;
    if (path === OPTIONAL_INTERCONNECTION && (!isObj(a.capex) || a.capex.interconnection_usd == null)) continue;
    quantity(errors, a, path);
  }
  if (a.genset !== undefined && a.genset !== null && !isObj(a.genset)) {
    errors.push(vErr('TYPE', 'assumptions.genset', 'assumptions.genset must be an object when present.'));
  }
  for (const grp of ['escalation', 'degradation', 'capex', 'om', 'replacements', 'fuel', 'itc', 'macrs', 'resilience_value', 'emissions', 'pricing']) {
    if (!isObj(a[grp])) errors.push(vErr('REQUIRED', `assumptions.${grp}`, `assumptions.${grp} is required.`));
  }
  if (a.tax_status !== undefined) oneOf(errors, a.tax_status, 'assumptions.tax_status', TAX_STATUSES);
  if (isObj(a.degradation)) bool(errors, a.degradation.enabled, 'assumptions.degradation.enabled');
  if (isObj(a.macrs)) bool(errors, a.macrs.bonus_enabled, 'assumptions.macrs.bonus_enabled');
  if (isObj(a.macrs) && a.macrs.non_energy_class_years != null) {
    const ne = a.macrs.non_energy_class_years;
    oneOf(errors, isQuantity(ne) ? ne.value : ne, 'assumptions.macrs.non_energy_class_years', MACRS_NON_ENERGY_CLASSES);
  }
  if (isObj(a.resilience_value)) bool(errors, a.resilience_value.enabled, 'assumptions.resilience_value.enabled');
  if (isObj(a.itc)) {
    for (const k of ['begin_construction', 'placed_in_service']) {
      if (a.itc[k] !== null && a.itc[k] !== undefined) isoDate(errors, a.itc[k], `assumptions.itc.${k}`);
    }
    for (const k of ['pwa', 'domestic_content', 'feoc_attested']) bool(errors, a.itc[k], `assumptions.itc.${k}`);
    const b = a.itc.begin_construction;
    const p = a.itc.placed_in_service;
    if (typeof b === 'string' && typeof p === 'string' && ISO_DATE.test(b) && ISO_DATE.test(p) && p < b) {
      errors.push(vErr('CONSTRAINT', 'assumptions.itc.placed_in_service', 'assumptions.itc.placed_in_service must not be before begin_construction.'));
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

/** Validate Site, then Design, then Assumptions; errors are concatenated in that order. */
export function validateAll(site, design, assumptions) {
  const errors = [];
  for (const r of [validateSite(site), validateDesign(design, site, assumptions), validateAssumptions(assumptions)]) {
    if (!r.ok) errors.push(...r.errors);
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}

// ---------------------------------------------------------------------------
// validateResult (ADR 0002 section 4)
// ---------------------------------------------------------------------------

const HOURLY_KEYS = Object.freeze([
  'load_kw', 'critical_kw', 'pv_ac_kw', 'pv_used_kw', 'bess_charge_kw', 'bess_discharge_kw', 'bess_aux_kw', 'soc',
  'genset_kw', 'grid_import_kw', 'grid_export_kw', 'curtail_kw', 'net_load_kw',
]);
const RESULT_KEYS = Object.freeze([
  'schema_version', 'ok', 'engine_version', 'site', 'design', 'labels', 'hourly', 'monthly', 'annual', 'outage',
  'yearly', 'emissions', 'finance', 'sizing', 'warnings', 'provenance',
]);

function scanFinite(v, path, errors, state) {
  if (state.count >= 5) return;
  if (v === undefined) {
    errors.push(vErr('UNDEFINED', path, `${path} is undefined; use null in the Result (ADR 0002 section 0.4).`));
    state.count += 1;
  } else if (typeof v === 'number') {
    if (!Number.isFinite(v)) {
      errors.push(vErr('NON_FINITE', path, `${path} is ${String(v)}; the Result must not contain NaN or Infinity.`));
      state.count += 1;
    }
  } else if (Array.isArray(v)) {
    for (let i = 0; i < v.length && state.count < 5; i += 1) scanFinite(v[i], `${path}[${i}]`, errors, state);
  } else if (ArrayBuffer.isView(v)) {
    errors.push(vErr('TYPE', path, `${path} is a typed array; the Result must be plain JSON (number[]).`));
    state.count += 1;
  } else if (v !== null && typeof v === 'object') {
    for (const k of Object.keys(v)) scanFinite(v[k], path ? `${path}.${k}` : k, errors, state);
  }
}

/** Structural check of a Result (result/1). Proposals and the dashboard read only these fields. */
export function validateResult(result) {
  const errors = [];
  if (!isObj(result)) return { ok: false, errors: [vErr('TYPE', 'result', 'result must be an object.')] };
  if (result.schema_version !== SCHEMA_VERSIONS.result) {
    errors.push(vErr('SCHEMA_VERSION', 'result.schema_version', `result.schema_version must be "${SCHEMA_VERSIONS.result}".`));
  }
  if (typeof result.ok !== 'boolean') {
    errors.push(vErr('TYPE', 'result.ok', 'result.ok must be true or false.'));
    return { ok: false, errors };
  }
  if (!Array.isArray(result.warnings)) errors.push(vErr('TYPE', 'result.warnings', 'result.warnings must be an array.'));
  else {
    result.warnings.forEach((w, i) => {
      if (!isObj(w) || typeof w.code !== 'string' || typeof w.module !== 'string' || typeof w.message !== 'string' || !['info', 'warn', 'block'].includes(w.severity)) {
        errors.push(vErr('TYPE', `result.warnings[${i}]`, `result.warnings[${i}] must be {code, severity, module, message}.`));
      } else if (result.ok && w.severity === 'block') {
        errors.push(vErr('CONSTRAINT', `result.warnings[${i}]`, `result.warnings[${i}] has severity "block", which is not allowed in a successful Result.`));
      }
    });
  }
  if (!result.ok) {
    if (!Array.isArray(result.errors) || result.errors.length < 1) {
      errors.push(vErr('REQUIRED', 'result.errors', 'A failed Result must carry a non-empty errors array.'));
    } else {
      result.errors.forEach((e, i) => {
        if (!isObj(e) || typeof e.code !== 'string' || typeof e.message !== 'string') errors.push(vErr('TYPE', `result.errors[${i}]`, `result.errors[${i}] must be {code, path, message}.`));
      });
    }
    return errors.length ? { ok: false, errors } : { ok: true };
  }
  for (const k of RESULT_KEYS) {
    if (!(k in result)) errors.push(vErr('REQUIRED', `result.${k}`, `result.${k} is required.`));
  }
  if (errors.length) return { ok: false, errors };

  if (result.hourly !== null) {
    if (!isObj(result.hourly)) errors.push(vErr('TYPE', 'result.hourly', 'result.hourly must be null or an object.'));
    else {
      for (const k of HOURLY_KEYS) {
        const a = result.hourly[k];
        if (!Array.isArray(a)) errors.push(vErr('TYPE', `result.hourly.${k}`, `result.hourly.${k} must be a number[] (plain array).`));
        else if (a.length !== HOURS_PER_YEAR) errors.push(vErr('LENGTH', `result.hourly.${k}`, `result.hourly.${k} must have ${HOURS_PER_YEAR} values (got ${a.length}).`, { value: a.length }));
      }
    }
  }
  if (!Array.isArray(result.monthly) || result.monthly.length !== 12) errors.push(vErr('LENGTH', 'result.monthly', 'result.monthly must have 12 entries.'));
  if (!Array.isArray(result.yearly)) errors.push(vErr('TYPE', 'result.yearly', 'result.yearly must be an array.'));
  if (isObj(result.finance) && Array.isArray(result.finance.cashflows) && Array.isArray(result.yearly) &&
      result.finance.cashflows.length !== result.yearly.length + 1) {
    errors.push(vErr('LENGTH', 'result.finance.cashflows', 'result.finance.cashflows must have horizon_years + 1 entries (year 0 .. N).'));
  }
  if (isObj(result.outage) && Array.isArray(result.outage.survival_by_duration)) {
    const s = result.outage.survival_by_duration;
    for (let i = 1; i < s.length; i += 1) {
      if (s[i] > s[i - 1]) {
        errors.push(vErr('CONSTRAINT', `result.outage.survival_by_duration[${i}]`, 'result.outage.survival_by_duration must be monotone non-increasing.'));
        break;
      }
    }
  }
  if (!Array.isArray(result.provenance)) errors.push(vErr('TYPE', 'result.provenance', 'result.provenance must be an array.'));
  else {
    result.provenance.forEach((p, i) => {
      if (!isObj(p) || typeof p.key !== 'string' || typeof p.label !== 'string' || typeof p.unit !== 'string' || typeof p.source !== 'string' || !SOURCE_PATTERN.test(p.source)) {
        errors.push(vErr('BAD_SOURCE', `result.provenance[${i}]`, `result.provenance[${i}] must be {key, label, value, unit, source} with source "S##", "user" or "quote".`));
      }
    });
  }
  scanFinite(result, 'result', errors, { count: 0 });
  return errors.length ? { ok: false, errors } : { ok: true };
}

// ---------------------------------------------------------------------------
// Normalisation: canonical shape, known keys only, plain arrays, trimmed text.
// Never coerces numbers or units; run validateX on the output.
// ---------------------------------------------------------------------------

const clone = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x, (_k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v))));
const trim = (s) => (typeof s === 'string' ? s.trim() : s);
const plainSeries = (a) => (a === undefined || a === null ? null : ArrayBuffer.isView(a) ? Array.from(a) : Array.isArray(a) ? a.slice() : a);

function pick(o, keys) {
  const out = {};
  for (const k of keys) out[k] = o && o[k] !== undefined ? o[k] : null;
  return out;
}

/** Canonical Site: known keys in contract order, typed arrays as number[], text trimmed, schema_version set. */
export function normalizeSite(site) {
  const s = isObj(site) ? site : {};
  const loc = isObj(s.location) ? s.location : {};
  const bld = isObj(s.building) ? s.building : {};
  const load = isObj(s.load) ? s.load : {};
  const crit = isObj(s.critical) ? s.critical : {};
  const pv = isObj(s.pv) ? s.pv : {};
  const t = isObj(s.tariff) ? s.tariff : {};
  const g = isObj(s.existing_genset) ? s.existing_genset : null;
  const rg = isObj(s.resilience_goal) ? s.resilience_goal : {};
  return {
    schema_version: SCHEMA_VERSIONS.site,
    id: trim(s.id) ?? null,
    name: trim(s.name) ?? null,
    synthetic: s.synthetic === undefined ? null : s.synthetic,
    location: { lat_deg: loc.lat_deg ?? null, lon_deg: loc.lon_deg ?? null, utc_offset_h: loc.utc_offset_h ?? null, egrid_subregion: trim(loc.egrid_subregion) ?? null },
    building: { type: bld.type ?? null, floor_area_m2: bld.floor_area_m2 ?? null },
    roof_area_m2: s.roof_area_m2 ?? null,
    carport_spaces: s.carport_spaces ?? 0,
    load: { tier: load.tier ?? null, year: load.year ?? null, source_label: trim(load.source_label) ?? null, hourly_kw: plainSeries(load.hourly_kw) },
    critical: {
      mode: crit.mode ?? null,
      percent: crit.percent === undefined ? null : clone(crit.percent),
      flat_kw: crit.flat_kw ?? null,
      hourly_kw: plainSeries(crit.hourly_kw),
    },
    tariff: {
      schema_version: SCHEMA_VERSIONS.tariff,
      name: trim(t.name) ?? null,
      illustrative: t.illustrative === undefined ? null : t.illustrative,
      currency: t.currency ?? null,
      fixed_monthly: t.fixed_monthly ?? null,
      energy_periods: Array.isArray(t.energy_periods) ? clone(t.energy_periods) : null,
      demand: isObj(t.demand) ? { ...clone(t.demand), ratchet: t.demand.ratchet ?? null } : null,
      export: isObj(t.export) ? pick(t.export, ['mode', 'rate_kwh']) : null,
      escalation_pct_yr: t.escalation_pct_yr ?? null,
      time_basis: t.time_basis ?? null,
    },
    existing_genset: g ? pick(g, ['rated_kw', 'tank_gal', 'fuel', 'permit_class', 'install_year']) : null,
    resilience_goal: pick(rg, ['duration_h', 'min_fraction_survived']),
    pv: { profile_id: pv.profile_id ?? null, profile: pv.profile === undefined ? null : pv.profile, live_requested: pv.live_requested === undefined ? false : pv.live_requested },
  };
}

/** Canonical Design (deep copy, known keys). Quantities are copied whole. */
export function normalizeDesign(design) {
  const d = isObj(design) ? design : {};
  const pv = isObj(d.pv) ? d.pv : {};
  const b = isObj(d.bess) ? d.bess : {};
  const g = isObj(d.genset) ? d.genset : {};
  const di = isObj(d.dispatch) ? d.dispatch : {};
  const certs = (o) => (Array.isArray(o.certifications) ? { certifications: clone(o.certifications) } : {});
  return {
    schema_version: SCHEMA_VERSIONS.design,
    transition: d.transition === undefined || d.transition === null ? 'break_before_make' : d.transition,
    pv: { ...pick(pv, ['kwdc', 'mount']), ...pickQ(pv, ['dc_ac_ratio', 'system_loss', 'inverter_eff']), ...certs(pv) },
    bess: { ...pick(b, ['kwh_nameplate', 'kwh_usable', 'kw']), ...pickQ(b, ['rte_ac', 'soc_min', 'soc_max', 'resilience_soc_floor', 'aux_fraction']), siting: b.siting ?? null, grid_forming: b.grid_forming === undefined || b.grid_forming === null ? true : b.grid_forming, ...certs(b) },
    genset: {
      ...pick(g, ['source', 'rated_kw', 'tank_gal', 'fuel']),
      ...pickQ(g, ['f0_gal_per_h_per_kw', 'f1_gal_per_kwh', 'min_load_ratio']),
      dispatch_mode: g.dispatch_mode ?? null,
      permit_non_emergency_tier4: g.permit_non_emergency_tier4 === undefined ? false : g.permit_non_emergency_tier4,
      nfpa110_level: g.nfpa110_level ?? null,
      nfpa110_class: g.nfpa110_class ?? null,
      ...pickQ(g, ['test_hours_per_yr']),
      ...(g.spinning_reserve_fraction !== undefined ? pickQ(g, ['spinning_reserve_fraction']) : {}), // legacy, kept only when present
      ...certs(g),
    },
    dispatch: { islanded_strategy: di.islanded_strategy ?? null, peak_shaving: di.peak_shaving ?? null, allow_export: di.allow_export ?? null, export_cap_kw: di.export_cap_kw ?? null },
  };
}

function pickQ(o, keys) {
  const out = {};
  for (const k of keys) out[k] = o && o[k] !== undefined && o[k] !== null ? clone(o[k]) : null;
  return out;
}

function withOutdoorFire(capex) {
  if (capex.bess_fire_fraction_outdoor === null) capex.bess_fire_fraction_outdoor = { ...OUTDOOR_FIRE_DEFAULT };
  return capex;
}

/** Canonical Assumptions (deep copy, known keys). */
export function normalizeAssumptions(a) {
  const x = isObj(a) ? a : {};
  const g = (k) => (isObj(x[k]) ? x[k] : {});
  const itc = g('itc');
  return {
    schema_version: SCHEMA_VERSIONS.assumptions,
    ...pickQ(x, ['horizon_years', 'discount_rate', 'tax_rate']),
    tax_status: x.tax_status ?? 'taxable',
    escalation: pickQ(g('escalation'), ['electricity', 'om', 'fuel']),
    degradation: { enabled: g('degradation').enabled === undefined ? true : g('degradation').enabled, ...pickQ(g('degradation'), ['pv_per_yr', 'bess_calendar_per_yr', 'bess_cycle_per_fec', 'bess_replace_soh']) },
    ...pickQ(x, ['pv_density_kwdc_per_m2']),
    capex: {
      ...withOutdoorFire(pickQ(g('capex'), ['pv_roof_usd_per_wdc', 'pv_carport_adder_usd_per_wdc', 'bess_usd_per_kwh', 'genset_usd_per_kw', 'controls_fraction', 'controls_min_usd', 'bess_fire_fraction', 'bess_fire_fraction_outdoor'])),
      // v3.1: optional, kept only when present (absent means 0).
      ...(g('capex').interconnection_usd != null ? pickQ(g('capex'), ['interconnection_usd']) : {}),
    },
    om: pickQ(g('om'), ['pv_usd_per_kwdc_yr', 'bess_fraction_capex_yr', 'genset_usd_per_kw_yr', 'genset_usd_per_kwh']),
    replacements: pickQ(g('replacements'), ['inverter_year', 'inverter_usd_per_wac']),
    fuel: pickQ(g('fuel'), ['diesel_usd_per_gal', 'natural_gas_usd_per_gal_equiv']),
    itc: {
      begin_construction: itc.begin_construction ?? null,
      placed_in_service: itc.placed_in_service ?? null,
      pwa: itc.pwa === undefined ? false : itc.pwa,
      domestic_content: itc.domestic_content === undefined ? false : itc.domestic_content,
      feoc_attested: itc.feoc_attested === undefined ? false : itc.feoc_attested,
    },
    macrs: {
      bonus_enabled: g('macrs').bonus_enabled === undefined ? false : g('macrs').bonus_enabled,
      // v3.1: optional, kept only when present (absent means the default, 7 years, user, V).
      ...(g('macrs').non_energy_class_years != null ? { non_energy_class_years: clone(g('macrs').non_energy_class_years) } : {}),
    },
    resilience_value: { enabled: g('resilience_value').enabled === undefined ? false : g('resilience_value').enabled, ...pickQ(g('resilience_value'), ['usd_per_kwh_unserved']) },
    emissions: pickQ(g('emissions'), ['diesel_kg_co2_per_gal']),
    pricing: pickQ(g('pricing'), ['markup']),
    // V2-15: optional group, kept only when present (absent means the default).
    ...(isObj(x.genset) ? { genset: pickQ(x.genset, ['spinning_reserve_fraction']) } : {}),
  };
}

/**
 * Convert the imported tariff file (docs/artifacts/sample-tariff.json format, escalation in percent)
 * into tariff/1, and return the escalation as a Quantity for assumptions.escalation.electricity
 * (ADR 0002 section 1.3). The percent -> fraction conversion happens here, once.
 * `escalation_pct_yr` stays in the tariff object (file format, percent) and the Quantity carries the fraction.
 */
export function importTariffFile(file) {
  const f = isObj(file) ? file : {};
  const tariff = {
    schema_version: SCHEMA_VERSIONS.tariff,
    name: trim(f.name) ?? null,
    illustrative: f.illustrative === undefined ? true : f.illustrative,
    currency: f.currency ?? 'USD',
    fixed_monthly: f.fixed_monthly ?? null,
    energy_periods: Array.isArray(f.energy_periods) ? clone(f.energy_periods) : null,
    demand: isObj(f.demand) ? { ...clone(f.demand), ratchet: f.demand.ratchet ?? null } : null,
    export: isObj(f.export) ? pick(f.export, ['mode', 'rate_kwh']) : null,
    escalation_pct_yr: f.escalation_pct_yr ?? null,
    time_basis: f.time_basis ?? 'local standard time, hour-beginning',
  };
  const pct = f.escalation_pct_yr;
  const escalation_electricity = typeof pct === 'number' && Number.isFinite(pct)
    ? q(pct / 100, 'fraction/yr', 'user', 'converted once from the tariff file escalation_pct_yr (percent)')
    : null;
  return { tariff, escalation_electricity };
}
