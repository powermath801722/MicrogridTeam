import { describe, expect, it } from 'vitest';
import { buildInputs, errorsFor, formFromBundle, slugify, tierOf } from './studyModel.js';
import { fakeBundle } from '../components/test-utils.jsx';

describe('studyModel', () => {
  it('round-trips a sample bundle: keeps sample load, tariff and ids, converts nothing by default', () => {
    const b = fakeBundle();
    const form = formFromBundle(b);
    const { site, design, assumptions, localErrors } = buildInputs(form, b, null);
    expect(localErrors).toEqual([]);
    expect(site.id).toBe('fake-site');
    expect(site.synthetic).toBe(true);
    expect(site.load).toBe(b.site.load);
    expect(site.tariff).toBe(b.site.tariff);
    expect(design.pv.kwdc).toBe(400);
    expect(assumptions.discount_rate).toEqual(b.assumptions.discount_rate); // blank override keeps default and its source
    expect(site.resilience_goal.min_fraction_survived).toBeCloseTo(0.9, 10);
  });

  it('does not mutate the base bundle', () => {
    const b = fakeBundle();
    const copy = JSON.stringify(b);
    const form = { ...formFromBundle(b), pvKwdc: '999', boc: '2027-01-01', discountPct: '8' };
    buildInputs(form, b, null);
    expect(JSON.stringify(b)).toBe(copy);
  });

  it('converts percentages once and marks overrides with their source', () => {
    const b = fakeBundle();
    const form = { ...formFromBundle(b), criticalMode: 'percent', criticalPercent: '45', discountPct: '8', bessUsdPerKwh: '480', dieselUsd: '5.1', horizon: '20' };
    const { site, assumptions } = buildInputs(form, b, null);
    expect(site.critical.percent).toEqual({ value: 0.45, unit: 'fraction', source: 'user' });
    expect(assumptions.discount_rate).toEqual({ value: 0.08, unit: 'fraction', source: 'user' });
    expect(assumptions.capex.bess_usd_per_kwh).toEqual({ value: 480, unit: 'USD/kWh', source: 'quote' });
    expect(assumptions.fuel.diesel_usd_per_gal.source).toBe('user');
    expect(assumptions.horizon_years).toEqual({ value: 20, unit: 'yr', source: 'user' });
  });

  it('records ITC dates (null when blank) and the FEOC attestation unchecked by default', () => {
    const b = fakeBundle();
    const blank = buildInputs(formFromBundle(b), b, null).assumptions.itc;
    expect(blank).toMatchObject({ begin_construction: null, placed_in_service: null, feoc_attested: false });
    const filled = buildInputs({ ...formFromBundle(b), boc: '2026-06-01', pis: '2027-11-30', feoc: true }, b, null).assumptions.itc;
    expect(filled).toMatchObject({ begin_construction: '2026-06-01', placed_in_service: '2027-11-30', feoc_attested: true });
  });

  it('uses a parsed CSV: tier is the user label, site is no longer synthetic, series critical needs the column', () => {
    const b = fakeBundle();
    const parsed = { ok: true, year: 2025, site_kw: new Float64Array(8760).fill(5), critical_kw: null };
    const form = { ...formFromBundle(b), loadSource: 'csv', csvTier: 'L2', name: 'My Plant' };
    const out = buildInputs(form, b, { fileName: 'x.csv', parsed });
    expect(out.site.load.tier).toBe('L2');
    expect(out.site.load.hourly_kw).toHaveLength(8760);
    expect(out.site.synthetic).toBe(false);
    expect(out.site.id).toBe('my-plant');
    expect(out.localErrors.map((e) => e.code)).toContain('CRITICAL_LOAD_REQUIRED');
    const ok = buildInputs({ ...form, criticalMode: 'flat_kw', criticalFlat: '20' }, b, { fileName: 'x.csv', parsed });
    expect(ok.localErrors).toEqual([]);
    expect(tierOf(form, b)).toBe('L2');
  });

  it('requires an upload when CSV is selected', () => {
    const b = fakeBundle();
    const out = buildInputs({ ...formFromBundle(b), loadSource: 'csv' }, b, null);
    expect(out.localErrors.map((e) => e.code)).toContain('LOAD_REQUIRED');
  });

  it('zeroes battery energy when power is zero and drops the existing genset when none', () => {
    const b = fakeBundle();
    const { design, site } = buildInputs({ ...formFromBundle(b), bessKw: '0', gensetSource: 'none' }, b, null);
    expect(design.bess).toMatchObject({ kw: 0, kwh_usable: 0, kwh_nameplate: 0 });
    expect(design.genset).toMatchObject({ source: 'none', rated_kw: 0, tank_gal: 0 });
    expect(site.existing_genset).toBeNull();
  });

  it('maps errors to fields by path prefix and slugifies names', () => {
    const errs = [{ path: 'design.bess.kwh_usable', message: 'x' }, { path: 'site.load.hourly_kw', message: 'y' }];
    expect(errorsFor(errs, 'design.bess.kwh_usable')).toHaveLength(1);
    expect(errorsFor(errs, 'site.load')).toHaveLength(1);
    expect(errorsFor(errs, 'design.pv.kwdc')).toHaveLength(0);
    expect(slugify('Bayview Clinic (synthetic)!')).toBe('bayview-clinic-synthetic');
  });
});

describe('REG v1-feedback #13: modelled load tier', () => {
  it('REG v1-feedback #13 tierOf returns modelled for the Tampa sample and a modelled CSV; Bayview stays synthetic', () => {
    const tampa = fakeBundle();
    tampa.site.id = 'tampa-outpatient-real';
    expect(tierOf(formFromBundle(tampa), tampa)).toBe('modelled');
    const bay = fakeBundle();
    bay.site.id = 'bayview-clinic';
    expect(tierOf(formFromBundle(bay), bay)).toBe('synthetic');
    const form = { ...formFromBundle(bay), loadSource: 'csv', csvTier: 'modelled' };
    expect(tierOf(form, bay)).toBe('modelled');
  });
});

describe('REG v3 NFPA 110 Class field', () => {
  it('REG v3 NFPA 110 Class field reaches the design', () => {
    const b = fakeBundle();
    const f = formFromBundle(b);
    expect(buildInputs({ ...f, gensetSource: 'new', nfpaClass: '48' }, b, null).design.genset.nfpa110_class).toBe(48);
    expect(buildInputs({ ...f, gensetSource: 'new', nfpaClass: '0.083' }, b, null).design.genset.nfpa110_class).toBe(0.083);
    expect(buildInputs({ ...f, gensetSource: 'new', nfpaClass: 'other', nfpaClassOther: '72' }, b, null).design.genset.nfpa110_class).toBe(72);
  });
  it('blank stays null', () => {
    const b = fakeBundle();
    const f = formFromBundle(b);
    expect(f.nfpaClass).toBe('');
    expect(buildInputs({ ...f, gensetSource: 'new', nfpaClass: '' }, b, null).design.genset.nfpa110_class).toBeNull();
    expect(buildInputs({ ...f, gensetSource: 'new', nfpaClass: 'other', nfpaClassOther: '' }, b, null).design.genset.nfpa110_class).toBeNull();
  });
});

describe('optional reserve, interconnection and MACRS inputs', () => {
  const run = (patch) => { const b = fakeBundle(); return buildInputs({ ...formFromBundle(b), ...patch }, b, null); };
  const bad = (o, path) => o.localErrors.some((e) => e.path === path);
  it('blank is omitted', () => {
    const o = run({});
    expect(o.assumptions.genset?.spinning_reserve_fraction).toBeUndefined();
    expect(o.assumptions.capex.interconnection_usd).toBeUndefined();
    expect(o.assumptions.macrs?.non_energy_class_years).toBeUndefined();
  });
  it('valid values are stored with unit conversion', () => {
    const o = run({ spinningReservePct: '15', interconnectionUsd: '25000', macrsNonEnergyYears: '15' });
    expect(o.assumptions.genset.spinning_reserve_fraction).toMatchObject({ value: 0.15, unit: 'fraction' });
    expect(run({ spinningReservePct: '0' }).assumptions.genset.spinning_reserve_fraction.value).toBe(0);
    expect(o.assumptions.capex.interconnection_usd.value).toBe(25000);
    expect(o.assumptions.macrs.non_energy_class_years.value).toBe(15);
  });
  it('invalid values give field errors', () => {
    expect(bad(run({ spinningReservePct: '60' }), 'assumptions.genset.spinning_reserve_fraction')).toBe(true);
    expect(bad(run({ spinningReservePct: '-1' }), 'assumptions.genset.spinning_reserve_fraction')).toBe(true);
    expect(bad(run({ interconnectionUsd: '-5' }), 'assumptions.capex.interconnection_usd')).toBe(true);
    expect(bad(run({ macrsNonEnergyYears: '10' }), 'assumptions.macrs.non_energy_class_years')).toBe(true);
  });
});
