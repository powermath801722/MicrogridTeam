// REG tests for the wave-4 fix round (Sam). Each finding id is in the test name.
import { describe, it, expect } from 'vitest';
import { validateSite, validateDesign, validateAssumptions, normalizeDesign, normalizeAssumptions, PV_HOURLY_MAX_KWH_PER_KWDC } from './schema.js';
import { makeDefaultDesign, makeDefaultAssumptions, OPTION_DEFAULTS, DEFAULTS, DEFAULT_LIST } from '../data/defaults.js';
import { getPvProfile } from '../data/pv/index.js';
import { loadSampleSite, SAMPLE_SITES } from '../data/sample-site/index.js';

const codes = (r) => (r.ok ? [] : r.errors.map((e) => e.code));
const paths = (r) => (r.ok ? [] : r.errors.map((e) => e.path));

describe('REG Grace F-04 design.bess.grid_forming', () => {
  it('REG Grace F-04 defaults to true with source user and validates as a boolean', () => {
    expect(OPTION_DEFAULTS['design.bess.grid_forming']).toMatchObject({ value: true, source: 'user' });
    expect(makeDefaultDesign().bess.grid_forming).toBe(true);
    const d = makeDefaultDesign(); d.bess.grid_forming = 'yes';
    expect(paths(validateDesign(d))).toContain('design.bess.grid_forming');
    d.bess.grid_forming = false;
    expect(validateDesign(d).ok).toBe(true);
  });
  it('REG Grace F-04 normalize fills true when absent and keeps false', () => {
    const d = makeDefaultDesign(); delete d.bess.grid_forming;
    expect(normalizeDesign(d).bess.grid_forming).toBe(true);
    d.bess.grid_forming = false;
    expect(normalizeDesign(d).bess.grid_forming).toBe(false);
  });
});

describe('REG Grace F-06 design.transition', () => {
  it('REG Grace F-06 default break_before_make; seamless allowed; others rejected', () => {
    expect(makeDefaultDesign().transition).toBe('break_before_make');
    const d = makeDefaultDesign();
    d.transition = 'seamless';
    expect(validateDesign(d).ok).toBe(true);
    d.transition = 'instant';
    expect(paths(validateDesign(d))).toContain('design.transition');
    expect(normalizeDesign(makeDefaultDesign()).transition).toBe('break_before_make');
  });
});

describe('REG Grace F-07 NFPA 110 level and class', () => {
  it('REG Grace F-07 level 1|2 and class hours validated, status V', () => {
    expect(OPTION_DEFAULTS['design.genset.nfpa110_level'].status).toBe('V');
    const d = makeDefaultDesign();
    d.genset.nfpa110_level = 1; d.genset.nfpa110_class = 72;
    expect(validateDesign(d).ok).toBe(true);
    d.genset.nfpa110_level = 3;
    expect(paths(validateDesign(d))).toContain('design.genset.nfpa110_level');
    d.genset.nfpa110_level = 2; d.genset.nfpa110_class = -1;
    expect(paths(validateDesign(d))).toContain('design.genset.nfpa110_class');
    d.genset.nfpa110_class = 'Class 72';
    expect(codes(validateDesign(d))).toContain('TYPE');
    const n = normalizeDesign({ ...makeDefaultDesign(), genset: { ...makeDefaultDesign().genset, nfpa110_level: 1, nfpa110_class: 72 } });
    expect([n.genset.nfpa110_level, n.genset.nfpa110_class]).toEqual([1, 72]);
  });
});

describe('REG Grace F-09 certifications[]', () => {
  it('REG Grace F-09 optional on pv, bess and genset; bad entries and over-cap rejected', () => {
    const d = makeDefaultDesign();
    d.pv.certifications = ['UL 61215']; d.bess.certifications = ['UL 9540', 'UL 9540A']; d.genset.certifications = ['UL 2200'];
    expect(validateDesign(d).ok).toBe(true);
    expect(normalizeDesign(d).bess.certifications).toEqual(['UL 9540', 'UL 9540A']);
    d.bess.certifications = [5];
    expect(paths(validateDesign(d))).toContain('design.bess.certifications[0]');
    d.bess.certifications = new Array(11).fill('x');
    expect(codes(validateDesign(d))).toContain('LENGTH');
    d.pv.certifications = 'UL';
    expect(paths(validateDesign(d))).toContain('design.pv.certifications');
  });
});

describe('REG Ruth F-4 assumptions.tax_status', () => {
  it('REG Ruth F-4 default taxable, enum validated, three samples tax_exempt', () => {
    expect(makeDefaultAssumptions().tax_status).toBe('taxable');
    const a = makeDefaultAssumptions(); a.tax_status = 'nonprofit';
    expect(paths(validateAssumptions(a))).toContain('assumptions.tax_status');
    a.tax_status = 'tax_exempt';
    expect(validateAssumptions(a).ok).toBe(true);
    expect(normalizeAssumptions(a).tax_status).toBe('tax_exempt');
    for (const s of SAMPLE_SITES) expect(loadSampleSite(s.id).assumptions.tax_status).toBe('tax_exempt');
  });
});

describe('REG Grace F-13 BESS fire fraction source', () => {
  it('REG Grace F-13 source is user (V), not S08, note cites docs/07', () => {
    const q = DEFAULTS.assumptions.capex.bess_fire_fraction;
    expect(q.source).toBe('user');
    expect(q.note).toMatch(/docs\/07/);
    expect(q.note).toMatch(/status V/);
    expect(DEFAULT_LIST.find((e) => e.key === 'assumptions.capex.bess_fire_fraction').source).toBe('user');
  });
});

describe('REG Viktor F-8 tariff array caps', () => {
  it('REG Viktor F-8 months over 12 and hours over 24 entries are rejected', () => {
    const { site } = loadSampleSite('harbor-school');
    expect(validateSite(site).ok).toBe(true);
    const bad = JSON.parse(JSON.stringify(site));
    const p = bad.tariff.energy_periods.find((x) => !x.default);
    p.months = new Array(13).fill(1);
    expect(paths(validateSite(bad))).toContain(`site.tariff.energy_periods[${bad.tariff.energy_periods.indexOf(p)}].months`);
    p.months = [1]; p.hours = new Array(25).fill(1);
    expect(paths(validateSite(bad))).toContain(`site.tariff.energy_periods[${bad.tariff.energy_periods.indexOf(p)}].hours`);
  });
});

describe('REG Zed F3 pv.profile hourly bounds', () => {
  const withProfile = (mut) => {
    const { site } = loadSampleSite('harbor-school');
    site.pv.profile = { dc_kwh_per_kwdc: new Array(8760).fill(0) };
    mut(site.pv.profile.dc_kwh_per_kwdc);
    return validateSite(site);
  };
  it('REG Zed F3 accepts 0..1.3, rejects negative, > 1.3, NaN, with the row', () => {
    expect(PV_HOURLY_MAX_KWH_PER_KWDC).toBe(1.3);
    expect(withProfile((a) => { a[12] = 1.3; }).ok).toBe(true);
    const hi = withProfile((a) => { a[40] = 1.31; });
    expect(codes(hi)).toContain('OUT_OF_RANGE');
    expect(hi.errors.find((e) => e.path.startsWith('site.pv.profile')).row).toBe(41);
    expect(codes(withProfile((a) => { a[3] = -0.01; }))).toContain('OUT_OF_RANGE');
    expect(codes(withProfile((a) => { a[3] = NaN; }))).toContain('TYPE');
  });
  it('REG Zed F3 the shipped PV profiles still validate', () => {
    for (const s of SAMPLE_SITES) {
      const { site } = loadSampleSite(s.id);
      site.pv.profile = getPvProfile(site.pv.profile_id);
      expect(validateSite(site)).toEqual({ ok: true });
    }
  });
});
