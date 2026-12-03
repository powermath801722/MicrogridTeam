// financeAtPrice.test.js: customer-position metrics at the proposed price (owner decision D-v2-2).
// Owner: economics-finance-analyst (Ben). Every expected value is reconciled to a hand calculation in the comments.
import { describe, it, expect } from 'vitest';
import { runAnalysis } from './index.js';
import { financeAtPrice, npv, irr, simplePayback, discountedPayback, CAPEX_LINE_ORDER } from './finance.js';
import { loadSampleSite, SAMPLE_SITES } from '../data/sample-site/index.js';
import { priceLines } from '../proposal/pricing.js';
import { mergeAssumptions } from '../data/defaults.js';

const cache = new Map();
function run(id, overrides = null) {
  const k = `${id}|${JSON.stringify(overrides)}`;
  if (!cache.has(k)) {
    const s = loadSampleSite(id);
    const a = overrides ? mergeAssumptions(s.assumptions, overrides) : s.assumptions;
    const r = runAnalysis(s.site, s.design, a);
    expect(r.ok).toBe(true);
    cache.set(k, r);
  }
  return cache.get(k);
}
const costLines = (r) => r.finance.capex_lines.map((l) => ({ key: l.id, price_usd: l.cost_usd }));
const scaled = (r, m) => r.finance.capex_lines.map((l) => ({ key: l.id, price_usd: l.cost_usd * m }));
const displayed = (r, markup = 0.15, contingency = 0) =>
  priceLines(r.finance.capex_lines, markup, { contingency }).lines.map((l) => ({ key: l.id, price_usd: l.price_display_usd }));

// Taxable owner with an eligible ITC (6 % base, no PWA, FEOC attested, BOC before 2026-07-04): exercises the ITC and
// MACRS-shield paths that the tax-exempt, ITC-0 sample defaults do not.
const TAXABLE_ITC = {
  tax_status: 'taxable',
  tax_rate: { value: 0.21, unit: 'fraction', source: 'user' },
  itc: { begin_construction: '2026-01-15', placed_in_service: '2027-06-01', pwa: true, domestic_content: false, feoc_attested: true },
};

const ids = SAMPLE_SITES.map((s) => s.id);

describe('financeAtPrice (D-v2-2)', () => {
  it('REG v2.1 financeAtPrice equals runFinance when priced lines equal the cost-basis lines', () => {
    expect(ids.length).toBe(4);
    for (const id of ids) {
      for (const ov of [null, TAXABLE_ITC]) {
        const r = run(id, ov);
        const f = r.finance;
        const p = financeAtPrice(r, costLines(r));
        expect(p.basis).toBe('proposed_price');
        expect(p.capex_total_usd).toBeCloseTo(f.capex_total_usd, 6);
        expect(p.itc_usd).toBeCloseTo(f.itc.total_usd, 6);
        expect(Math.abs(p.npv_usd - f.npv_usd)).toBeLessThan(1e-6);
        for (const k of ['irr', 'simple_payback_years', 'discounted_payback_years']) {
          if (f[k] === null) expect(p[k]).toBe(null);
          else expect(Math.abs(p[k] - f[k])).toBeLessThan(1e-6);
        }
      }
    }
    // The taxable variant really exercises a non-zero ITC and shield.
    expect(run('bayview-clinic', TAXABLE_ITC).finance.itc.total_usd).toBeGreaterThan(0);
  });

  it('REG v2.1 financeAtPrice at Tampa default pricing', () => {
    const r = run('tampa-outpatient-real');
    const f = r.finance;
    const lines = displayed(r);
    // Hand check of year 0: cost lines pv 720,000; bess 550,000; bess_fire 16,500; controls 192,975 (sum 1,479,475).
    // × 1.15 = 828,000; 632,500; 18,975 → 19,000; 221,921.25 → 221,900 ($100 steps) ⇒ 1,701,400.
    expect(lines.reduce((s, l) => s + l.price_usd, 0)).toBe(1701400);
    const p = financeAtPrice(r, lines);
    expect(p.capex_total_usd).toBe(1701400);
    // Tax-exempt owner, ITC rate 0 (FEOC not attested) ⇒ no ITC, no shield; only year 0 changes.
    expect(f.tax_status).toBe('tax_exempt');
    expect(p.itc_usd).toBe(0);
    // PV of the delta = −(1,701,400 − 1,479,475) = −221,925 at t = 0 (red-team estimate ≈ −$222k).
    expect(p.npv_usd - f.npv_usd).toBeCloseTo(-221925, 6);
    expect(p.npv_usd).toBeCloseTo(-1243264.364008, 4);
    // Independent rebuild of the flows from the Result rows.
    const flows = f.cashflows.map((row) => row.net_usd);
    flows[0] = -1701400;
    expect(p.irr).toBeCloseTo(irr(flows), 12);
    expect(p.npv_usd).toBeCloseTo(npv(0.07, flows), 6);
    expect(p.simple_payback_years).toBe(simplePayback(flows));
    expect(p.discounted_payback_years).toBe(discountedPayback(0.07, flows));
    expect(p.irr).toBeLessThan(f.irr);
  });

  it('a higher price gives a lower NPV (monotonic), with ITC and shield in play', () => {
    for (const ov of [null, TAXABLE_ITC]) {
      const r = run('bayview-clinic', ov);
      let prev = Infinity;
      for (const m of [0.8, 1, 1.15, 1.3, 1.6]) {
        const p = financeAtPrice(r, scaled(r, m));
        expect(p.npv_usd).toBeLessThan(prev);
        prev = p.npv_usd;
      }
    }
  });

  it('taxable hand check: ΔNPV = −ΔP + ΔITC/(1+r) + tax × Σ ΔMACRS_t/(1+r)^t', () => {
    const r = run('bayview-clinic', TAXABLE_ITC);
    const f = r.finance;
    const lines = scaled(r, 1.15);
    const p = financeAtPrice(r, lines);
    const P = f.capex_total_usd * 1.15;
    const ratio = f.itc.total_usd / f.capex_total_usd; // controls are not ITC-basis lines, so ITC scales with the lines
    const solar = f.capex_lines.filter((l) => l.itc_tech === 'solar').reduce((s, l) => s + l.cost_usd, 0) * 1.15;
    const storage = f.capex_lines.filter((l) => l.itc_tech === 'storage').reduce((s, l) => s + l.cost_usd, 0) * 1.15;
    const itcNew = solar * f.itc.solar.rate + storage * f.itc.storage.rate;
    expect(p.itc_usd).toBeCloseTo(itcNew, 6);
    expect(p.itc_usd).toBeCloseTo(f.itc.total_usd * 1.15, 6);
    expect(ratio).toBeGreaterThan(0);
    // v3.1: energy lines (solar + storage) on 5-yr with the ITC reduction; controls etc. on 7-yr (default), no reduction.
    const E = f.capex_lines.filter((l) => l.itc_tech !== null).reduce((s, l) => s + l.cost_usd, 0);
    const NE = f.capex_total_usd - E;
    const dE = (1.15 * E - 0.5 * itcNew) - (E - 0.5 * f.itc.total_usd);
    const dNE = 0.15 * NE;
    const m5 = [0.20, 0.32, 0.192, 0.1152, 0.1152, 0.0576];
    const m7 = [0.1429, 0.2449, 0.1749, 0.1249, 0.0893, 0.0892, 0.0893, 0.0446];
    let pvShield = 0;
    for (let k = 0; k < 8; k++) pvShield += 0.21 * (dE * (m5[k] ?? 0) + dNE * m7[k]) / 1.07 ** (k + 1);
    const expected = -(P - f.capex_total_usd) + (itcNew - f.itc.total_usd) / 1.07 + pvShield;
    expect(p.npv_usd - f.npv_usd).toBeCloseTo(expected, 4);
  });

  it('an ITC rate of 0 stays 0 at any price', () => {
    const r = run('tampa-outpatient-real');
    expect(r.finance.itc.solar.rate).toBe(0);
    expect(r.finance.itc.storage.rate).toBe(0);
    for (const m of [0.5, 1, 1.15, 3, 10]) {
      expect(financeAtPrice(r, scaled(r, m)).itc_usd).toBe(0);
    }
    expect(financeAtPrice(r, [...displayed(r, 0.15, 0.1)]).itc_usd).toBe(0);
  });

  it('REG v3 contingency excluded from ITC and MACRS basis', () => {
    // Unspent contingency is not a cost (app/docs/tax-basis-note.md Q2): year-0 outflow only.
    const C = 150000;
    for (const ov of [null, TAXABLE_ITC]) {
      const r = run('bayview-clinic', ov);
      const lines = displayed(r);
      const p0 = financeAtPrice(r, lines);
      const p1 = financeAtPrice(r, [...lines, { key: 'contingency', price_usd: C }]);
      expect(p1.itc_usd).toBe(p0.itc_usd); // ITC unchanged by contingency
      expect(p1.capex_total_usd - p0.capex_total_usd).toBe(C); // capex rises by exactly C
      if (ov === null) {
        // Tax-exempt owner: no shield, so NPV falls by exactly C at t = 0.
        expect(r.finance.tax_status).toBe('tax_exempt');
        expect(p0.npv_usd - p1.npv_usd).toBeCloseTo(C, 6);
      } else {
        expect(p0.itc_usd).toBeGreaterThan(0);
        // Taxable: no extra MACRS shield either, so NPV still falls by exactly C.
        expect(p0.npv_usd - p1.npv_usd).toBeCloseTo(C, 6);
      }
      // Contingency 0 gives identical results.
      expect(financeAtPrice(r, [...lines, { key: 'contingency', price_usd: 0 }])).toEqual(p0);
    }
  });

  it('rejects unknown, duplicate, negative and missing priced lines', () => {
    const r = run('tampa-outpatient-real');
    const base = costLines(r);
    expect(() => financeAtPrice(r, [...base, { key: 'margin', price_usd: 1 }])).toThrow(/unknown/);
    expect(() => financeAtPrice(r, [...base, base[0]])).toThrow(/duplicate/);
    expect(() => financeAtPrice(r, base.map((l) => (l.key === 'pv' ? { ...l, price_usd: -1 } : l)))).toThrow();
    expect(() => financeAtPrice(r, base.map((l) => (l.key === 'pv' ? { ...l, price_usd: NaN } : l)))).toThrow();
    expect(() => financeAtPrice(r, base.filter((l) => l.key !== 'pv'))).toThrow(/no price/);
    // Zero-cost lines may be omitted.
    expect(financeAtPrice(r, base.filter((l) => l.price_usd > 0)).npv_usd).toBe(r.finance.npv_usd);
    expect(CAPEX_LINE_ORDER).toContain('controls');
  });

  it('is pure: does not mutate the Result or the priced lines', () => {
    const r = run('harbor-school');
    const before = JSON.stringify(r);
    const lines = displayed(r);
    const lb = JSON.stringify(lines);
    const a = financeAtPrice(r, lines);
    const b = financeAtPrice(r, lines);
    expect(a).toEqual(b);
    expect(JSON.stringify(r)).toBe(before);
    expect(JSON.stringify(lines)).toBe(lb);
  });
});
