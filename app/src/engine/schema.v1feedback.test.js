// REG tests for v1-feedback items 3 and 13 (schema/data side). Owner: Sam.
import { describe, it, expect } from 'vitest';
import { validateSite, validateAssumptions, normalizeAssumptions, LOAD_TIERS_V1 } from './schema.js';
import { DEFAULTS, DEFAULT_LIST, DEFAULT_LABELS, makeDefaultAssumptions } from '../data/defaults.js';
import { loadSampleSite } from '../data/sample-site/index.js';
import { FINANCE_MODULE_DEFAULTS } from './finance.js';

const codes = (r) => (r.ok ? [] : r.errors.map((e) => e.code));
const withTier = (t) => { const { site } = loadSampleSite('bayview-clinic'); site.load.tier = t; return validateSite(site); };

describe('REG v1-feedback #3 fire-protection assumption labels', () => {
  it('REG v1-feedback #3 indoor row is relabelled and an outdoor row exists (0.03, user, V note)', () => {
    expect(DEFAULT_LABELS['assumptions.capex.bess_fire_fraction']).toBe('BESS fire protection, indoor siting (share of BESS capex)');
    expect(DEFAULT_LABELS['assumptions.capex.bess_fire_fraction_outdoor']).toBe('BESS fire protection, outdoor siting (share of BESS capex)');
    expect(DEFAULTS.assumptions.capex.bess_fire_fraction.value).toBe(0.05);
    const o = DEFAULTS.assumptions.capex.bess_fire_fraction_outdoor;
    expect(o).toMatchObject({ value: 0.03, unit: 'fraction', source: 'user' });
    expect(o.note).toMatch(/^V:/);
    expect(DEFAULT_LIST.find((e) => e.key === 'assumptions.capex.bess_fire_fraction_outdoor').source).toBe('user');
  });
  it('REG v1-feedback #3 outdoor default equals the finance.js constant and survives normalize + validate', () => {
    expect(DEFAULTS.assumptions.capex.bess_fire_fraction_outdoor.value).toBe(FINANCE_MODULE_DEFAULTS.bess_fire_fraction_outdoor.value);
    const a = makeDefaultAssumptions();
    expect(validateAssumptions(a).ok).toBe(true);
    expect(normalizeAssumptions(a).capex.bess_fire_fraction_outdoor.value).toBe(0.03);
  });
});

describe('REG v1-feedback #3 back-compat', () => {
  it('REG v1-feedback #3 assumptions without the outdoor key still validate and get 0.03', () => {
    const a = makeDefaultAssumptions();
    delete a.capex.bess_fire_fraction_outdoor;
    expect(validateAssumptions(a).ok).toBe(true);
    expect(normalizeAssumptions(a).capex.bess_fire_fraction_outdoor).toMatchObject({ value: 0.03, unit: 'fraction', source: 'user' });
    a.capex.bess_fire_fraction_outdoor = { value: 0.9, unit: 'fraction', source: 'user' };
    expect(validateAssumptions(a).ok).toBe(false);
    a.capex.bess_fire_fraction_outdoor = { value: 0.03, unit: 'USD', source: 'user' };
    expect(validateAssumptions(a).ok).toBe(false);
  });
});

describe('REG v1-feedback #13 modelled load tier', () => {
  it('REG v1-feedback #13 schema accepts modelled', () => {
    expect(LOAD_TIERS_V1).toContain('modelled');
    expect(withTier('modelled').ok).toBe(true);
  });
  it('REG v1-feedback #13 L3 and L4 are still rejected', () => {
    for (const t of ['L3', 'L4']) expect(codes(withTier(t))).toContain('TIER_NOT_SUPPORTED');
  });
  it('REG v1-feedback #13 only the Tampa real sample is modelled; Bayview stays synthetic', () => {
    const t = loadSampleSite('tampa-outpatient-real').site;
    expect(t.load.tier).toBe('modelled');
    expect(t.load.source_label).toMatch(/^Modelled from NREL public data \(ComStock\)/);
    for (const id of ['bayview-clinic', 'harbor-school', 'riverside-water']) expect(loadSampleSite(id).site.load.tier).toBe('synthetic');
  });
});
