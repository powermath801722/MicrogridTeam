// Colocated tests for incentives.js (owner: tariff-incentive-analyst). Table-driven date-boundary tests.
import { describe, it, expect } from 'vitest';
import { itcRate, computeItc, FEOC_STORAGE_THRESHOLDS, TAX_DISCLAIMER, ITC_DATES } from './incentives.js';

const OK = { pwa: true, domestic_content: false, feoc_attested: true, under_1mwac: false };

describe('solar termination date gates [S26 H][S27 H]', () => {
  // BOC day before / of / after Jul 4 2026  ×  PIS day before / of / after Dec 31 2027 → 1 Jan 2028
  const table = [
    // boc,          pis,           rate, code
    ['2026-07-03', '2028-01-01', 0.3, null], // BOC before deadline: not terminated
    ['2026-07-04', '2028-01-01', 0.3, null], // BOC on the deadline (on or before) : not terminated
    ['2026-07-05', '2028-01-01', 0, 'SOLAR_DEADLINE_MISSED'], // day after + PIS after 2027
    ['2026-07-05', '2027-12-31', 0.3, null], // day after, PIS on the deadline
    ['2026-07-05', '2027-12-30', 0.3, null], // day after, PIS day before
    ['2026-09-01', '2027-12-31', 0.3, null], // REQ-ECO-03 AC1
    ['2026-09-01', '2028-03-01', 0, 'SOLAR_DEADLINE_MISSED'], // REQ-ECO-03 AC2
  ];
  it.each(table)('BOC %s, PIS %s → rate %s', (boc, pis, rate, code) => {
    const r = itcRate({ tech: 'solar', begin_construction: boc, placed_in_service: pis, ...OK });
    expect(r.rate).toBeCloseTo(rate, 12);
    expect(r.deadline_banner).toBe(true);
    if (code) {
      expect(r.reasons).toContain(code);
      expect(r.warnings.map((w) => w.code)).toContain('ITC_SOLAR_DEADLINE_MISSED');
    }
    expect(r.reason).toContain(TAX_DISCLAIMER);
  });

  it('applied deadline is the PIS date for BOC after Jul 4 2026, the BOC date otherwise', () => {
    expect(itcRate({ tech: 'solar', begin_construction: '2026-07-05', placed_in_service: '2027-06-01', ...OK }).applied_deadline.date).toBe('2027-12-31');
    expect(itcRate({ tech: 'solar', begin_construction: '2026-07-04', placed_in_service: '2027-06-01', ...OK }).applied_deadline.date).toBe('2026-07-04');
  });

  it('BOC on/before Jul 4 2026 with PIS 2029: not zeroed, warns to confirm (REQ-ECO-03 AC3)', () => {
    const r = itcRate({ tech: 'solar', begin_construction: '2026-06-01', placed_in_service: '2029-06-01', ...OK });
    expect(r.rate).toBeCloseTo(0.3, 12);
    expect(r.warnings.map((w) => w.code)).toContain('ITC_SOLAR_BOC_CONFIRM');
  });

  it('warns past the ~4-year continuity safe harbor (BOC 2025 → PIS 2030-01-01)', () => {
    const r = itcRate({ tech: 'solar', begin_construction: '2025-03-01', placed_in_service: '2030-01-01', ...OK });
    expect(r.warnings.map((w) => w.code)).toContain('ITC_CONTINUITY_SAFE_HARBOR_EXCEEDED');
    const r2 = itcRate({ tech: 'solar', begin_construction: '2025-03-01', placed_in_service: '2029-12-31', ...OK });
    expect(r2.warnings.map((w) => w.code)).not.toContain('ITC_CONTINUITY_SAFE_HARBOR_EXCEEDED');
  });
});

describe('storage [S26 H][S28 H]', () => {
  it('is not subject to the solar termination (REQ-ECO-03 AC4): storage-only eligible', () => {
    const r = itcRate({ tech: 'storage', begin_construction: '2026-09-01', placed_in_service: '2028-06-01', ...OK });
    expect(r.rate).toBeCloseTo(0.3, 12);
    expect(r.eligible).toBe(true);
    expect(r.deadline_banner).toBe(false);
  });
  it.each([
    ['2033-12-31', 0.3],
    ['2034-01-01', 0],
    ['2035-05-01', 0],
  ])('BOC %s → %s (2034+ phase-down not modelled; verify) (REQ-ECO-03 AC7)', (boc, rate) => {
    const r = itcRate({ tech: 'storage', begin_construction: boc, placed_in_service: '2036-01-01', ...OK });
    expect(r.rate).toBeCloseTo(rate, 12);
    if (rate === 0) {
      expect(r.reasons).toContain('PHASE_DOWN_NOT_MODELLED');
      expect(r.reason).toMatch(/not modelled; verify/);
    }
  });
});

describe('FEOC attestation [S26 H][S29 M]', () => {
  it.each(['solar', 'storage'])('%s: BOC ≥ 2026-01-01 without attestation → 0 (REQ-ECO-03 AC5)', (tech) => {
    const r = itcRate({ tech, begin_construction: '2026-01-01', placed_in_service: '2026-12-01', pwa: true, feoc_attested: false });
    expect(r.rate).toBe(0);
    expect(r.reasons).toContain('FEOC_NOT_ATTESTED');
  });
  it('BOC 2025-12-31 is not FEOC-gated', () => {
    const r = itcRate({ tech: 'storage', begin_construction: '2025-12-31', placed_in_service: '2026-12-01', pwa: true, feoc_attested: false });
    expect(r.rate).toBeCloseTo(0.3, 12);
  });
  it('attested → info "attested by the customer; not verified"', () => {
    const r = itcRate({ tech: 'storage', begin_construction: '2026-02-01', placed_in_service: '2026-12-01', ...OK });
    expect(r.warnings.find((w) => w.code === 'ITC_FEOC_ATTESTED_NOT_VERIFIED').message).toBe('FEOC compliance attested by the customer; not verified by this study.');
  });
  it('threshold constants equal docs/07 §7.4 (REQ-ECO-04 AC3)', () => {
    expect(FEOC_STORAGE_THRESHOLDS).toEqual({ 2026: 0.55, 2027: 0.6, 2028: 0.65, 2029: 0.7, 2030: 0.75 });
  });
});

describe('dates required (REQ-ECO-03 AC6, REQ-NEG-09)', () => {
  it.each([
    [null, '2027-01-01'],
    ['2026-09-01', null],
    [undefined, undefined],
    ['2026-9-1', '2027-01-01'],
    ['2027-02-01', '2027-01-01'],
  ])('BOC %s / PIS %s → 0', (boc, pis) => {
    const r = itcRate({ tech: 'storage', begin_construction: boc, placed_in_service: pis, ...OK });
    expect(r.rate).toBe(0);
    expect(r.eligible).toBe(false);
  });
});

describe('rates', () => {
  const base = { tech: 'storage', begin_construction: '2026-09-01', placed_in_service: '2027-06-01', feoc_attested: true };
  it.each([
    [{ pwa: false, under_1mwac: false, domestic_content: false }, 0.06],
    [{ pwa: true, under_1mwac: false, domestic_content: false }, 0.3],
    [{ pwa: false, under_1mwac: true, domestic_content: false }, 0.3],
    [{ pwa: true, under_1mwac: false, domestic_content: true }, 0.4],
    [{ pwa: false, under_1mwac: false, domestic_content: true }, 0.08], // statute §48E(a)(3)(A)(ii)(I): +2 pp at base
  ])('%o → %s', (flags, rate) => {
    expect(itcRate({ ...base, ...flags }).rate).toBeCloseTo(rate, 12);
  });
});

describe('computeItc', () => {
  const lines = [
    { id: 'pv', cost_usd: 720000, itc_tech: 'solar' },
    { id: 'bess', cost_usd: 550000, itc_tech: 'storage' },
    { id: 'genset', cost_usd: 0, itc_tech: null },
    { id: 'controls', cost_usd: 190500, itc_tech: null },
  ];
  it('applies per-technology basis × rate and the solar deadline banner', () => {
    const r = computeItc({ capex_lines: lines, itc: { begin_construction: '2026-09-01', placed_in_service: '2027-11-01', pwa: true, domestic_content: false, feoc_attested: true }, pv_kwac: 333, bess_kw: 250 });
    expect(r.solar.basis_usd).toBe(720000);
    expect(r.solar.amount_usd).toBeCloseTo(216000, 6);
    expect(r.storage.amount_usd).toBeCloseTo(165000, 6);
    expect(r.total_usd).toBeCloseTo(381000, 6);
    expect(r.deadline_banner).toBe(true);
    expect(r.disclaimer).toBe('Not tax advice; confirm with a qualified tax advisor.');
  });
  it('fresh form (null dates, FEOC unchecked) → 0 with reasons (REQ-ECO-04 AC1)', () => {
    const r = computeItc({ capex_lines: lines, itc: { begin_construction: null, placed_in_service: null, pwa: false, domestic_content: false, feoc_attested: false }, pv_kwac: 333, bess_kw: 250 });
    expect(r.total_usd).toBe(0);
    expect(r.solar.reasons).toContain('MISSING_DATES');
    // F-1: BOC missing ⇒ the continuity path is not established, so the Dec 31 2027 deadline banner is raised.
    expect(r.deadline_banner).toBe(true);
  });
  it('solar deadline missed, storage still eligible', () => {
    const r = computeItc({ capex_lines: lines, itc: { begin_construction: '2026-09-01', placed_in_service: '2028-01-01', pwa: false, domestic_content: false, feoc_attested: true }, pv_kwac: 333, bess_kw: 250 });
    expect(r.solar.amount_usd).toBe(0);
    expect(r.storage.rate).toBeCloseTo(0.3, 12); // under 1 MWac
    // F-1: the banner explains WHY the solar credit is 0 here; it is raised whatever the rate.
    expect(r.deadline_banner).toBe(true);
  });
  it('dates constants are the docs/07 lines', () => {
    expect(ITC_DATES).toEqual({ solar_boc_deadline: '2026-07-04', solar_pis_deadline: '2027-12-31', feoc_boc_from: '2026-01-01', storage_phasedown_boc_from: '2034-01-01' });
  });
});

describe('wave-4 regressions (incentives)', () => {
  const lines = [
    { id: 'pv', cost_usd: 720000, itc_tech: 'solar' },
    { id: 'bess', cost_usd: 550000, itc_tech: 'storage' },
  ];
  const base = { begin_construction: '2026-03-01', placed_in_service: '2027-06-01', pwa: true, domestic_content: false };
  it('REG Ruth-F-14: the solar and storage ITC_FEOC_REQUIRED warnings are distinguishable', () => {
    const r = computeItc({ capex_lines: lines, itc: { ...base, feoc_attested: false }, pv_kwac: 333, bess_kw: 250 });
    const feoc = r.warnings.filter((x) => x.code === 'ITC_FEOC_REQUIRED');
    expect(feoc.length).toBe(2);
    expect(feoc.map((x) => x.tech).sort()).toEqual(['solar', 'storage']);
    expect(feoc.map((x) => x.result_key).sort()).toEqual(['finance.itc.solar.rate', 'finance.itc.storage.rate']);
    expect(new Set(feoc.map((x) => x.message)).size).toBe(2);
    expect(feoc.find((x) => x.tech === 'storage').message).toMatch(/≥ 55 % for 2026/);
  });
  it('REG D3: elective pay at ≥ 1 MWac without domestic content → ITC_ELECTIVE_PAY_DC_VERIFY, rate unchanged (rule unverified)', () => {
    const r = computeItc({ capex_lines: lines, itc: { ...base, feoc_attested: true, elective_pay: true }, pv_kwac: 1500, bess_kw: 1000 });
    const v = r.warnings.filter((x) => x.code === 'ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(v.map((x) => x.tech).sort()).toEqual(['solar', 'storage']);
    expect(v[0].severity).toBe('warn');
    expect(r.solar.rate).toBeCloseTo(0.3, 12);
    expect(r.storage.rate).toBeCloseTo(0.3, 12);
  });
  it('REG D3: no ITC_ELECTIVE_PAY_DC_VERIFY under 1 MWac, with domestic content, when taxable, or when the ITC is 0', () => {
    const codes = (args) => computeItc({ capex_lines: lines, pv_kwac: 1500, bess_kw: 1000, ...args }).warnings.map((x) => x.code);
    expect(codes({ itc: { ...base, feoc_attested: true, elective_pay: true }, pv_kwac: 999, bess_kw: 999 })).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(codes({ itc: { ...base, feoc_attested: true, elective_pay: true, domestic_content: true } })).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(codes({ itc: { ...base, feoc_attested: true, elective_pay: false } })).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(codes({ itc: { ...base, feoc_attested: false, elective_pay: true } })).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
    // top-level argument overrides itc.elective_pay (index.js can pass the owner tax status)
    expect(codes({ itc: { ...base, feoc_attested: true }, elective_pay: true })).toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(itcRate({ tech: 'solar', ...base, feoc_attested: true, elective_pay: true, under_1mwac: false }).warnings.map((x) => x.code)).toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
  });
  it('REG Claire-ITC-text: DATE_INVALID, PIS_BEFORE_BOC and NO_BASIS have plain-text reasons', async () => {
    const { reasonText, ITC_REASON_TEXT } = await import('./incentives.js');
    for (const c of ['DATE_INVALID', 'PIS_BEFORE_BOC', 'NO_BASIS', 'MISSING_DATES', 'FEOC_NOT_ATTESTED', 'RATE_30_PWA', 'RATE_6_BASE']) {
      expect(reasonText(c), c).not.toBe(c);
      expect(ITC_REASON_TEXT[c]).toBeTruthy();
    }
    expect(itcRate({ tech: 'solar', begin_construction: '2026-13-01', placed_in_service: '2027-01-01' }).reason).toMatch(/valid YYYY-MM-DD/);
    expect(itcRate({ tech: 'solar', begin_construction: '2026-05-01', placed_in_service: '2026-04-01' }).reason).toMatch(/before the begin-construction/);
    const r = computeItc({ capex_lines: [lines[1]], itc: { ...base, feoc_attested: true }, pv_kwac: 0, bess_kw: 250 });
    expect(r.solar.reasons).toEqual(['NO_BASIS']);
    expect(r.solar.reason).toMatch(/no credit basis/);
  });
});

describe('v1-feedback #1 / red-team F-1 (incentives)', () => {
  const pvOnly = [{ id: 'pv', cost_usd: 720000, itc_tech: 'solar' }, { id: 'bess', cost_usd: 550000, itc_tech: 'storage' }];
  const noPv = [{ id: 'pv', cost_usd: 0, itc_tech: 'solar' }, { id: 'bess', cost_usd: 550000, itc_tech: 'storage' }];
  const run = (lines, itc) => computeItc({ capex_lines: lines, itc: { placed_in_service: '2027-12-15', pwa: false, domestic_content: false, ...itc }, pv_kwac: 333, bess_kw: 250 });
  const banner = (r) => r.warnings.filter((x) => x.code === 'ITC_SOLAR_DEADLINE_BANNER');

  it('REG v1-feedback #1 deadline banner raised for solar after the BOC cutoff even when FEOC blocks the credit', () => {
    // Tampa-like: BOC 2027-04-01, FEOC not attested ⇒ solar rate 0, but the PIS deadline still binds [S26 H][S27 H].
    const r = run(pvOnly, { begin_construction: '2027-04-01', feoc_attested: false });
    expect(r.solar.rate).toBe(0);
    expect(r.solar.reasons).toContain('FEOC_NOT_ATTESTED');
    expect(r.deadline_banner).toBe(true);
    expect(banner(r).length).toBe(1);
    expect(banner(r)[0].result_key).toBe('finance.itc.deadline_banner');
    // Rate and amount unchanged by the fix.
    expect(r.solar.amount_usd).toBe(0);
    expect(r.total_usd).toBe(0);
    // No solar ⇒ false.
    const n = run(noPv, { begin_construction: '2027-04-01', feoc_attested: false });
    expect(n.deadline_banner).toBe(false);
    expect(banner(n).length).toBe(0);
    // BOC on or before the cutoff (continuity path) ⇒ false, either FEOC state.
    for (const feoc_attested of [false, true]) {
      const b = run(pvOnly, { begin_construction: '2026-07-04', feoc_attested });
      expect(b.deadline_banner).toBe(false);
      expect(banner(b).length).toBe(0);
    }
  });

  // Date-boundary table on the BOC line, both sides, both FEOC states.
  it.each([
    ['2026-07-03', false], ['2026-07-04', false], ['2026-07-05', true], ['2027-04-01', true], [null, true], ['', true], ['07/05/2026', true],
  ])('BOC %s ⇒ deadline_banner %s (FEOC attested or not)', (boc, expected) => {
    for (const feoc_attested of [false, true]) {
      expect(run(pvOnly, { begin_construction: boc, feoc_attested }).deadline_banner).toBe(expected);
    }
  });
});
