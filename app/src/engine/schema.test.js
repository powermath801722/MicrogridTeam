import { describe, it, expect } from 'vitest';
import {
  q, val, isQuantity, UNITS, BOUNDS, CSV_MAX_BYTES, TEXT_MAX_CHARS, SCHEMA_VERSIONS, QUANTITY_FIELDS,
  validateSite, validateDesign, validateAssumptions, validateAll, validateResult,
  unwrapQuantities, collectQuantities, normalizeSite, normalizeDesign, normalizeAssumptions, importTariffFile,
} from './schema.js';
import { EngineError } from './errors.js';
import { loadSampleSite } from '../data/sample-site/index.js';
import { makeDefaultDesign, makeDefaultAssumptions } from '../data/defaults.js';

const bay = () => loadSampleSite('bayview-clinic');
const codes = (r) => (r.ok ? [] : r.errors.map((e) => e.code));
const paths = (r) => (r.ok ? [] : r.errors.map((e) => e.path));

describe('Quantity helpers', () => {
  it('q builds {value,unit,source[,note]}', () => {
    expect(q(0.07, 'fraction', 'S18')).toEqual({ value: 0.07, unit: 'fraction', source: 'S18' });
    expect(q(1, 'yr', 'user', 'n').note).toBe('n');
  });
  it('q throws EngineError on unknown unit, bad source, bad value', () => {
    expect(() => q(1, 'percent', 'user')).toThrow(EngineError);
    expect(() => q(1, 'fraction', 'S1')).toThrow(/Source/);
    expect(() => q(1, 'fraction', 'vendor')).toThrow(EngineError);
    expect(() => q(NaN, 'fraction', 'user')).toThrow(EngineError);
  });
  it('val / isQuantity', () => {
    expect(val(q(3, 'kW', 'user'))).toBe(3);
    expect(val(5)).toBe(5);
    expect(isQuantity({ value: 1, unit: 'kW', source: 'user' })).toBe(true);
    expect(isQuantity(5)).toBe(false);
    expect(isQuantity(null)).toBe(false);
  });
  it('exports contract constants', () => {
    expect(CSV_MAX_BYTES).toBe(10485760);
    expect(TEXT_MAX_CHARS).toBe(200);
    expect(Object.isFrozen(UNITS)).toBe(true);
    expect(SCHEMA_VERSIONS.site).toBe('site/1');
    expect(BOUNDS['design.pv.kwdc']).toEqual({ min: 0, max: 5000 });
  });
});

describe('valid samples', () => {
  it.each(['bayview-clinic', 'harbor-school', 'riverside-water'])('%s validates', (id) => {
    const { site, design, assumptions } = loadSampleSite(id);
    expect(validateSite(site)).toEqual({ ok: true });
    expect(validateDesign(design, site, assumptions)).toEqual({ ok: true });
    expect(validateAssumptions(assumptions)).toEqual({ ok: true });
    expect(validateAll(site, design, assumptions).ok).toBe(true);
  });
  it('default design and assumptions validate', () => {
    expect(validateDesign(makeDefaultDesign())).toEqual({ ok: true });
    expect(validateAssumptions(makeDefaultAssumptions())).toEqual({ ok: true });
  });
});

describe('validateSite: every invalid field gives a named error', () => {
  const bad = (mut) => { const { site } = bay(); mut(site); return validateSite(site); };
  it('non-object', () => expect(codes(validateSite(null))).toEqual(['TYPE']));
  it('lat one step beyond the bound names the field and bound', () => {
    const r = bad((s) => { s.location.lat_deg = 90.0001; });
    expect(paths(r)).toContain('site.location.lat_deg');
    const e = r.errors.find((x) => x.path === 'site.location.lat_deg');
    expect(e.code).toBe('OUT_OF_RANGE');
    expect(e.bound).toEqual({ min: -90, max: 90 });
    expect(e.message).toMatch(/site\.location\.lat_deg.*-90.*90/);
  });
  it('roof area beyond 100,000 m2', () => expect(codes(bad((s) => { s.roof_area_m2 = 100001; }))).toContain('OUT_OF_RANGE'));
  it('NaN, Infinity and numeric strings are TYPE errors, never coerced', () => {
    for (const v of [NaN, Infinity, '12', null]) {
      const r = bad((s) => { s.roof_area_m2 = v; });
      expect(codes(r)).toContain('TYPE');
    }
  });
  it('name over 200 characters', () => expect(paths(bad((s) => { s.name = 'x'.repeat(201); }))).toContain('site.name'));
  it('bad slug id', () => expect(paths(bad((s) => { s.id = 'Bad Id'; }))).toContain('site.id'));
  it('missing egrid subregion', () => expect(codes(bad((s) => { s.location.egrid_subregion = ''; }))).toContain('EGRID_SUBREGION_REQUIRED'));
  it('L3 / L4 tiers are rejected (REQ-NEG-02)', () => {
    expect(codes(bad((s) => { s.load.tier = 'L3'; }))).toContain('TIER_NOT_SUPPORTED');
    expect(codes(bad((s) => { s.load.tier = 'L4'; }))).toContain('TIER_NOT_SUPPORTED');
    expect(codes(bad((s) => { s.load.tier = 'L9'; }))).toContain('OUT_OF_RANGE');
  });
  it('leap load year is rejected', () => expect(paths(bad((s) => { s.load.year = 2024; }))).toContain('site.load.year'));
  it('hourly_kw wrong length', () => {
    const r = bad((s) => { s.load.hourly_kw = s.load.hourly_kw.slice(0, 8759); });
    expect(codes(r)).toContain('LENGTH');
  });
  it('hourly_kw negative / too large value reports the index', () => {
    const r1 = bad((s) => { s.load.hourly_kw[4320] = -1; });
    expect(r1.errors[0].path).toBe('site.load.hourly_kw[4320]');
    expect(r1.errors[0].row).toBe(4321);
    expect(codes(bad((s) => { s.load.hourly_kw[5] = 100001; }))).toContain('OUT_OF_RANGE');
    expect(codes(bad((s) => { s.load.hourly_kw[5] = NaN; }))).toContain('TYPE');
  });
  it('critical mode missing', () => expect(codes(bad((s) => { s.critical.mode = null; }))).toContain('CRITICAL_LOAD_REQUIRED'));
  it('critical percent mode needs a fraction Quantity', () => {
    expect(codes(bad((s) => { s.critical = { mode: 'percent', percent: null, flat_kw: null, hourly_kw: null }; }))).toContain('CRITICAL_LOAD_REQUIRED');
    expect(codes(bad((s) => { s.critical = { mode: 'percent', percent: q(45, 'kW', 'user'), flat_kw: null, hourly_kw: null }; }))).toContain('UNIT_MISMATCH');
    expect(validateSite((() => { const { site } = bay(); site.critical = { mode: 'percent', percent: q(0.45, 'fraction', 'user'), flat_kw: null, hourly_kw: null }; return site; })()).ok).toBe(true);
    expect(codes(bad((s) => { s.critical = { mode: 'percent', percent: q(1.5, 'fraction', 'user'), flat_kw: null, hourly_kw: null }; }))).toContain('OUT_OF_RANGE');
  });
  it('critical flat_kw mode', () => {
    expect(codes(bad((s) => { s.critical = { mode: 'flat_kw', percent: null, flat_kw: null, hourly_kw: null }; }))).toContain('CRITICAL_LOAD_REQUIRED');
    expect(validateSite((() => { const { site } = bay(); site.critical = { mode: 'flat_kw', percent: null, flat_kw: 60, hourly_kw: null }; return site; })()).ok).toBe(true);
  });
  it('existing genset needs a tank', () => {
    expect(codes(bad((s) => { s.existing_genset.tank_gal = 0; }))).toContain('GENSET_TANK_REQUIRED');
    expect(codes(bad((s) => { delete s.existing_genset.tank_gal; }))).toContain('GENSET_TANK_REQUIRED');
    expect(paths(bad((s) => { s.existing_genset.permit_class = 'prime'; }))).toContain('site.existing_genset.permit_class');
  });
  it('resilience goal bounds', () => {
    expect(paths(bad((s) => { s.resilience_goal.duration_h = 337; }))).toContain('site.resilience_goal.duration_h');
    expect(paths(bad((s) => { s.resilience_goal.duration_h = 0; }))).toContain('site.resilience_goal.duration_h');
    expect(paths(bad((s) => { s.resilience_goal.min_fraction_survived = 1.1; }))).toContain('site.resilience_goal.min_fraction_survived');
  });
  it('tariff structure', () => {
    expect(codes(bad((s) => { s.tariff.energy_periods[2].default = false; s.tariff.energy_periods[2].months = [1]; s.tariff.energy_periods[2].hours = [1]; }))).toContain('CONSTRAINT');
    expect(codes(bad((s) => { s.tariff.energy_periods.push({ id: 'x', rate_kwh: 1, default: true }); }))).toContain('CONSTRAINT');
    expect(paths(bad((s) => { s.tariff.energy_periods[0].months = [13]; }))).toContain('site.tariff.energy_periods[0].months');
    expect(codes(bad((s) => { s.tariff.demand.on_peak_period_ids = ['nope']; }))).toContain('CONSTRAINT');
    expect(codes(bad((s) => { s.tariff.export.mode = 'free'; }))).toContain('OUT_OF_RANGE');
    expect(codes(bad((s) => { s.tariff.schema_version = 'tariff/2'; }))).toContain('SCHEMA_VERSION');
  });
  it('schema_version and synthetic flag', () => {
    expect(codes(bad((s) => { s.schema_version = 'site/2'; }))).toContain('SCHEMA_VERSION');
    expect(paths(bad((s) => { s.synthetic = 'yes'; }))).toContain('site.synthetic');
  });
  it('formula-looking and markup text is accepted as plain text (rendered by React escaping)', () => {
    expect(bad((s) => { s.name = '=HYPERLINK("x")<script>alert(1)</script>'; }).ok).toBe(true);
  });
});

describe('validateDesign', () => {
  const { site, design: d0, assumptions } = bay();
  const bad = (mut, withSite = true) => { const d = JSON.parse(JSON.stringify(d0)); mut(d); return validateDesign(d, withSite ? site : undefined, withSite ? assumptions : undefined); };
  it('pv one step beyond bound', () => {
    const r = bad((d) => { d.pv.kwdc = 5001; }, false);
    expect(r.errors[0]).toMatchObject({ code: 'OUT_OF_RANGE', path: 'design.pv.kwdc', bound: { min: 0, max: 5000 } });
  });
  it('roof limit uses roof_area_m2 x density', () => {
    const r = bad((d) => { d.pv.kwdc = 469; });
    expect(codes(r)).toContain('CONSTRAINT');
    expect(bad((d) => { d.pv.kwdc = 468; }).ok).toBe(true);
  });
  it('carport mount needs carport spaces', () => {
    const s2 = JSON.parse(JSON.stringify(site)); s2.carport_spaces = 0;
    const d = JSON.parse(JSON.stringify(d0)); d.pv.mount = 'carport';
    expect(validateDesign(d, s2).ok).toBe(false);
  });
  it('usable must not exceed nameplate (REQ-NEG-07)', () => {
    expect(paths(bad((d) => { d.bess.kwh_usable = 1200; }))).toContain('design.bess.kwh_usable');
  });
  it('battery kw > 0 requires energy; kw = 0 requires zero energy', () => {
    expect(codes(bad((d) => { d.bess.kwh_usable = 0; d.bess.kwh_nameplate = 0; }))).toContain('REQUIRED');
    expect(codes(bad((d) => { d.bess.kw = 0; }))).toContain('CONSTRAINT');
  });
  it('bess_kwh bounds', () => expect(paths(bad((d) => { d.bess.kwh_nameplate = 20001; d.bess.kwh_usable = 20001; }))).toContain('design.bess.kwh_usable'));
  it('Quantity unit checks', () => {
    expect(codes(bad((d) => { d.bess.rte_ac = { value: 88, unit: 'percent', source: 'user' }; }))).toContain('UNKNOWN_UNIT');
    expect(codes(bad((d) => { d.bess.rte_ac = q(0.88, 'ratio', 'S38'); }))).toContain('UNIT_MISMATCH');
    expect(codes(bad((d) => { d.bess.rte_ac = 0.88; }))).toContain('TYPE');
    expect(codes(bad((d) => { d.bess.rte_ac = { value: 0.88, unit: 'fraction', source: 'vendor' }; }))).toContain('BAD_SOURCE');
    expect(codes(bad((d) => { d.bess.rte_ac = q(0.4, 'fraction', 'user'); }))).toContain('OUT_OF_RANGE');
    expect(codes(bad((d) => { d.bess.rte_ac = null; }))).toContain('REQUIRED');
  });
  it('soc ordering and resilience floor', () => {
    expect(codes(bad((d) => { d.bess.soc_min = q(0.9, 'fraction', 'user'); d.bess.soc_max = q(0.5, 'fraction', 'user'); }))).toContain('CONSTRAINT');
    expect(codes(bad((d) => { d.bess.resilience_soc_floor = q(0.05, 'fraction', 'user'); }))).toContain('CONSTRAINT');
    expect(bad((d) => { d.bess.resilience_soc_floor = q(0.3, 'fraction', 'user'); }).ok).toBe(true);
  });
  it('genset: tank required, source consistency, economic needs permit, test hours <= 100', () => {
    expect(codes(bad((d) => { d.genset.tank_gal = 0; }))).toContain('GENSET_TANK_REQUIRED');
    expect(codes(bad((d) => { d.genset.source = 'none'; }))).toContain('CONSTRAINT');
    expect(codes(bad((d) => { d.genset.dispatch_mode = 'economic'; }))).toContain('CONSTRAINT');
    expect(bad((d) => { d.genset.dispatch_mode = 'economic'; d.genset.permit_non_emergency_tier4 = true; }).ok).toBe(true);
    expect(paths(bad((d) => { d.genset.test_hours_per_yr = q(101, 'h/yr', 'user'); }))).toContain('design.genset.test_hours_per_yr.value');
  });
  it('existing genset requires site.existing_genset', () => {
    const s2 = JSON.parse(JSON.stringify(site)); s2.existing_genset = null;
    expect(validateDesign(d0, s2).ok).toBe(false);
  });
  it('critical load must exist for a resilient design', () => {
    const s2 = JSON.parse(JSON.stringify(site)); s2.critical.mode = null;
    expect(codes(validateDesign(d0, s2))).toContain('CRITICAL_LOAD_REQUIRED');
  });
  it('dispatch enums and export cap', () => {
    expect(paths(bad((d) => { d.dispatch.islanded_strategy = 'XX'; }))).toContain('design.dispatch.islanded_strategy');
    expect(paths(bad((d) => { d.dispatch.export_cap_kw = -1; }))).toContain('design.dispatch.export_cap_kw');
    expect(bad((d) => { d.dispatch.export_cap_kw = 0; }).ok).toBe(true);
  });
});

describe('validateAssumptions', () => {
  const bad = (mut) => { const a = makeDefaultAssumptions(); mut(a); return validateAssumptions(a); };
  it('bounds: horizon, discount, markup', () => {
    expect(paths(bad((a) => { a.horizon_years = q(41, 'yr', 'user'); }))).toContain('assumptions.horizon_years.value');
    expect(paths(bad((a) => { a.horizon_years = q(0, 'yr', 'user'); }))).toContain('assumptions.horizon_years.value');
    expect(paths(bad((a) => { a.discount_rate = q(0.21, 'fraction', 'user'); }))).toContain('assumptions.discount_rate.value');
    expect(paths(bad((a) => { a.pricing.markup = q(0.41, 'fraction', 'user'); }))).toContain('assumptions.pricing.markup.value');
  });
  it('percent mistakes are caught: 7 with unit fraction is out of range, unit percent is unknown', () => {
    expect(codes(bad((a) => { a.discount_rate = q(7, 'fraction', 'user'); }))).toContain('OUT_OF_RANGE');
    expect(codes(bad((a) => { a.discount_rate = { value: 7, unit: 'percent', source: 'user' }; }))).toContain('UNKNOWN_UNIT');
  });
  it('missing groups and Quantities', () => {
    expect(codes(bad((a) => { delete a.capex; }))).toContain('REQUIRED');
    expect(codes(bad((a) => { delete a.tax_rate; }))).toContain('REQUIRED');
  });
  it('ITC dates: real calendar dates or null', () => {
    expect(bad((a) => { a.itc.begin_construction = '2027-02-29'; }).ok).toBe(false);
    expect(bad((a) => { a.itc.begin_construction = '27-01-01'; }).ok).toBe(false);
    expect(bad((a) => { a.itc.begin_construction = '2027-04-01'; a.itc.placed_in_service = '2027-03-01'; }).ok).toBe(false);
    expect(bad((a) => { a.itc.begin_construction = '2028-02-29'; }).ok).toBe(true);
  });
  it('booleans are checked', () => {
    expect(bad((a) => { a.itc.feoc_attested = 'true'; }).ok).toBe(false);
    expect(bad((a) => { a.degradation.enabled = 1; }).ok).toBe(false);
  });
  it('inverter year must be whole', () => expect(bad((a) => { a.replacements.inverter_year = q(13.5, 'year-index', 'user'); }).ok).toBe(false));
});

describe('validateAll concatenates Site, Design, Assumptions errors in order', () => {
  it('orders errors', () => {
    const { site, design, assumptions } = bay();
    site.roof_area_m2 = -1; design.pv.kwdc = -1; assumptions.tax_rate = null;
    const r = validateAll(site, design, assumptions);
    expect(r.ok).toBe(false);
    const first = (p) => r.errors.findIndex((e) => e.path.startsWith(p));
    expect(first('site.')).toBeLessThan(first('design.'));
    expect(first('design.')).toBeLessThan(first('assumptions.'));
  });
});

describe('unwrap / provenance helpers', () => {
  it('unwrapQuantities replaces Quantities and typed arrays', () => {
    const u = unwrapQuantities({ a: q(1, 'kW', 'user'), b: [q(2, 'kW', 'user')], c: new Float64Array([1, 2]), d: null, e: 'x' });
    expect(u).toEqual({ a: 1, b: [2], c: [1, 2], d: null, e: 'x' });
  });
  it('collectQuantities lists in key order with prefix', () => {
    const list = collectQuantities(makeDefaultAssumptions(), 'assumptions');
    expect(list[0].key).toBe('assumptions.horizon_years');
    expect(list.every((e) => /^(S\d\d|user|quote)$/.test(e.source))).toBe(true);
  });
  it('every QUANTITY_FIELDS path with a default is covered', () => {
    const keys = new Set([...collectQuantities(makeDefaultDesign(), 'design'), ...collectQuantities(makeDefaultAssumptions(), 'assumptions')].map((e) => e.key));
    for (const [p, spec] of Object.entries(QUANTITY_FIELDS)) if (!spec.null) expect(keys.has(p), p).toBe(true);
  });
});

describe('normalisation', () => {
  it('normalizeSite yields a valid canonical site, typed arrays become arrays, unknown keys dropped', () => {
    const { site } = bay();
    site.load.hourly_kw = Float64Array.from(site.load.hourly_kw);
    site.name = '  Bayview  ';
    site.junk = 1;
    const n = normalizeSite(site);
    expect(n.junk).toBeUndefined();
    expect(Array.isArray(n.load.hourly_kw)).toBe(true);
    expect(n.name).toBe('Bayview');
    expect(validateSite(n).ok).toBe(true);
  });
  it('normalizeDesign / normalizeAssumptions round-trip valid objects unchanged', () => {
    const { design, assumptions } = bay();
    expect(normalizeDesign(design)).toEqual(design);
    expect(normalizeAssumptions(assumptions)).toEqual(assumptions);
  });
  it('normalisation never coerces: a string number stays and still fails validation', () => {
    const { site } = bay(); site.roof_area_m2 = '2600';
    expect(validateSite(normalizeSite(site)).ok).toBe(false);
  });
  it('importTariffFile converts percent escalation once', () => {
    const { tariff, escalation_electricity } = importTariffFile({ name: 'T', fixed_monthly: 1, energy_periods: [{ id: 'a', rate_kwh: 0.1, default: true }], demand: { facility_rate_kw: 1, on_peak_rate_kw: 1, on_peak_period_ids: [], ratchet: null }, export: { mode: 'none', rate_kwh: 0 }, escalation_pct_yr: 2.5 });
    expect(tariff.schema_version).toBe('tariff/1');
    expect(tariff.illustrative).toBe(true);
    expect(escalation_electricity).toEqual(expect.objectContaining({ value: 0.025, unit: 'fraction/yr', source: 'user' }));
  });
});

describe('validateResult', () => {
  const arr = (n, v = 0) => new Array(n).fill(v);
  const good = () => ({
    schema_version: 'result/1', ok: true, engine_version: '1.0.0',
    site: {}, design: {}, labels: {},
    hourly: Object.fromEntries(['load_kw', 'critical_kw', 'pv_ac_kw', 'pv_used_kw', 'bess_charge_kw', 'bess_discharge_kw', 'bess_aux_kw', 'soc', 'genset_kw', 'grid_import_kw', 'grid_export_kw', 'curtail_kw', 'net_load_kw'].map((k) => [k, arr(8760)])),
    monthly: arr(12, {}), annual: {}, outage: { survival_by_duration: [1, 0.9, 0.9, 0.5] },
    yearly: [{}, {}], emissions: {}, finance: { cashflows: [{}, {}, {}] }, sizing: null,
    warnings: [{ code: 'A', severity: 'info', module: 'm', message: 'x' }],
    provenance: [{ key: 'assumptions.discount_rate', label: 'Discount', value: 0.07, unit: 'fraction', source: 'S18' }],
  });
  it('accepts a well-formed result', () => expect(validateResult(good())).toEqual({ ok: true }));
  it('accepts a failed result with errors', () => expect(validateResult({ schema_version: 'result/1', ok: false, errors: [{ code: 'X', path: 'p', message: 'm' }], warnings: [] }).ok).toBe(true));
  it('rejects NaN, undefined, typed arrays, wrong lengths, block warnings, non-monotone survival, bad provenance', () => {
    let r = good(); r.annual = { x: NaN }; expect(codes(validateResult(r))).toContain('NON_FINITE');
    r = good(); r.annual = { x: undefined }; expect(codes(validateResult(r))).toContain('UNDEFINED');
    r = good(); r.hourly.soc = new Float64Array(8760); expect(validateResult(r).ok).toBe(false);
    r = good(); r.hourly.soc = arr(8759); expect(codes(validateResult(r))).toContain('LENGTH');
    r = good(); r.warnings[0].severity = 'block'; expect(codes(validateResult(r))).toContain('CONSTRAINT');
    r = good(); r.outage.survival_by_duration = [0.5, 0.9]; expect(codes(validateResult(r))).toContain('CONSTRAINT');
    r = good(); r.provenance[0].source = 'vendor'; expect(codes(validateResult(r))).toContain('BAD_SOURCE');
    r = good(); r.finance.cashflows = [{}]; expect(codes(validateResult(r))).toContain('LENGTH');
    r = good(); delete r.labels; expect(codes(validateResult(r))).toContain('REQUIRED');
  });
});
