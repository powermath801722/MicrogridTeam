// finance.v31.test.js: v3.1 regression tests. Owner: economics-finance-analyst (Ben).
// Items: (1) MACRS by property class, (2) per-technology ITC at the price, (3) utility-side interconnection line.
// Every expected value is reconciled to a hand calculation in the comments. Not tax advice.
import { describe, it, expect } from 'vitest';
import { runAnalysis } from './index.js';
import {
  MACRS_5YR_HY, MACRS_7YR_HY, MACRS_15YR_HY, CAPEX_LINE_ORDER, FINANCE_MODULE_DEFAULTS,
  macrsSchedule, runFinance, buildCapexLines, financeAtPrice,
} from './finance.js';
import { validateAssumptions } from './schema.js';
import { loadSampleSite, SAMPLE_SITES } from '../data/sample-site/index.js';
import { priceLines } from '../proposal/pricing.js';
import { mergeAssumptions, makeDefaultAssumptions, OPTION_DEFAULTS, DEFAULT_LABELS } from '../data/defaults.js';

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
const displayed = (r, markup = 0.15) =>
  priceLines(r.finance.capex_lines, markup).lines.map((l) => ({ key: l.id, price_usd: l.price_display_usd }));
const costLines = (r) => r.finance.capex_lines.map((l) => ({ key: l.id, price_usd: l.cost_usd }));

const TAXABLE_ITC = {
  tax_status: 'taxable',
  tax_rate: { value: 0.21, unit: 'fraction', source: 'user' },
  itc: { begin_construction: '2026-01-15', placed_in_service: '2027-06-01', pwa: true, domestic_content: false, feoc_attested: true },
};
const CLASS5 = { macrs: { bonus_enabled: false, non_energy_class_years: 5 } };

// Pre-v3.1 engine (single 5-year class, no interconnection line), captured on this branch before the change.
const BEFORE = {
  'bayview-clinic|def': { npv: -816014.9741610754, irr: 0.0004573179978173414 },
  'bayview-clinic|tax': { npv: -369985.39268730325, irr: 0.024311160685289934 },
  'harbor-school|def': { npv: -793085.2487920554, irr: 0.0017062350132128756 },
  'harbor-school|tax': { npv: -356845.4358640199, irr: 0.025621672999779577 },
  'riverside-water|def': { npv: -888777.9548301853, irr: -0.013716890922339076 },
  'riverside-water|tax': { npv: -441708.5293367909, irr: 0.009050606294596975 },
  'tampa-outpatient-real|def': { npv: -1021339.3640080477, irr: -0.02505739744376286 },
  'tampa-outpatient-real|tax': { npv: -532191.6606664113, irr: -0.0019480244268635257 },
};

function params(over = {}) {
  const yearly = [];
  for (let y = 1; y <= 25; y++) yearly.push({ year: y, bill_savings_usd: 0, pv_kwh: 1, bess_replaced: false, genset_fuel_gal: 0 });
  return {
    horizon_years: 25, discount_rate: 0.07, tax_rate: 0.21, tax_status: 'taxable', tax_basis: 'depreciation_shield_only',
    escalation: { electricity: 0, om: 0, fuel: 0 },
    capex_lines: [
      { id: 'pv', qty: 0, cost_usd: 1000000, unit_cost: 0, itc_tech: 'solar' },
      { id: 'genset', qty: 0, cost_usd: 200000, unit_cost: 0, itc_tech: null },
    ],
    itc: { total_usd: 300000 }, macrs: { bonus_enabled: false },
    om: { pv_usd_per_kwdc_yr: 0, bess_fraction_capex_yr: 0, genset_usd_per_kw_yr: 0, genset_usd_per_kwh: 0 },
    replacements: { inverter_year: 13, inverter_usd_per_wac: 0 }, yearly,
    resilience_value: { enabled: false, usd_per_kwh_unserved: 0 }, unserved_avoided_kwh_per_yr: 0, sizes: { pv_kwac: 0 },
    ...over,
  };
}

describe('REG v3.1 item 1: MACRS by property class', () => {
  it('half-year tables match IRS Pub. 946 Table A-1 and sum to 1', () => {
    expect(Array.from(MACRS_7YR_HY)).toEqual([0.1429, 0.2449, 0.1749, 0.1249, 0.0893, 0.0892, 0.0893, 0.0446]);
    expect(MACRS_15YR_HY.length).toBe(16);
    for (const t of [MACRS_5YR_HY, MACRS_7YR_HY, MACRS_15YR_HY]) expect(t.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    expect(macrsSchedule({ basis_usd: 100, horizon_years: 3, class_years: 15 })).toEqual([0, 5, 9.5, 8.55]);
    expect(() => macrsSchedule({ basis_usd: 1, horizon_years: 3, class_years: 10 })).toThrow(/5, 7 or 15/);
  });

  it('hand case: PV 1,000,000 (ITC 300,000) on 5-yr, genset 200,000 on 7-yr (default)', () => {
    // energy basis 1,000,000 − 150,000 = 850,000; non-energy 200,000 (no ITC reduction); total 1,050,000
    // dep1 = 0.20 × 850,000 + 0.1429 × 200,000 = 170,000 + 28,580 = 198,580; dep8 = 0.0446 × 200,000 = 8,920
    const f = runFinance(params());
    expect(f.depreciable_basis_usd).toBe(1050000);
    expect(f.macrs_classes.map((c) => [c.class, c.years, c.source, c.basis_usd])).toEqual([
      ['energy', 5, 'S30', 850000], ['non_energy', 7, 'user', 200000],
    ]);
    expect(f.macrs_schedule[1]).toBeCloseTo(198580, 6);
    expect(f.macrs_schedule[7]).toBeCloseTo(0.0893 * 200000, 6);
    expect(f.macrs_schedule[8]).toBeCloseTo(8920, 6);
    expect(f.macrs_schedule.reduce((a, b) => a + b, 0)).toBeCloseTo(1050000, 6);
    expect(f.cashflows[1].tax_benefit_usd).toBeCloseTo(0.21 * 198580, 6);
    expect(f.assumptions.macrs_non_energy_class_years).toMatchObject({ value: 7, unit: 'yr', source: 'user' });
    expect(f.assumptions.macrs_non_energy_class_years.note).toMatch(/V: confirm asset class with a tax adviser/);
  });

  it('class 15 and bonus: genset 200,000 → dep1 10,000 (15-yr); bonus 100 % puts each class in year 1', () => {
    const f15 = runFinance(params({ macrs: { bonus_enabled: false, non_energy_class_years: { value: 15, unit: 'yr', source: 'quote' } } }));
    expect(f15.macrs_schedule[1]).toBeCloseTo(170000 + 10000, 6);
    expect(f15.assumptions.macrs_non_energy_class_years).toMatchObject({ value: 15, source: 'quote' });
    const fb = runFinance(params({ macrs: { bonus_enabled: true, non_energy_class_years: 7 } }));
    expect(fb.macrs_schedule[1]).toBeCloseTo(1050000, 6);
    expect(fb.macrs_schedule.slice(2).every((x) => x === 0)).toBe(true);
    expect(() => runFinance(params({ macrs: { non_energy_class_years: 10 } }))).toThrow(/5, 7 or 15/);
  });

  it('non_energy_class_years = 5 with interconnection 0 reproduces the pre-v3.1 cost-basis numbers bit for bit (4 samples)', () => {
    for (const s of SAMPLE_SITES) {
      for (const [tag, ov] of [['def', CLASS5], ['tax', { ...TAXABLE_ITC, ...CLASS5 }]]) {
        const f = run(s.id, ov).finance;
        const b = BEFORE[`${s.id}|${tag}`];
        expect(f.npv_usd).toBe(b.npv);
        expect(f.irr).toBe(b.irr);
        // Single-class path: identical to the v3 schedule on capex − 0.5 × ITC.
        expect(f.macrs_schedule).toEqual(macrsSchedule({ basis_usd: f.capex_total_usd - 0.5 * f.itc.total_usd, horizon_years: 25 }));
      }
    }
  });

  it('default class 7 lowers the cost-basis NPV of a taxable owner (slower shield) and leaves tax-exempt owners unchanged', () => {
    for (const s of SAMPLE_SITES) {
      expect(run(s.id).finance.npv_usd).toBe(BEFORE[`${s.id}|def`].npv); // tax-exempt: no shield
      expect(run(s.id, TAXABLE_ITC).finance.npv_usd).toBeLessThan(BEFORE[`${s.id}|tax`].npv);
    }
  });

  it('financeAtPrice recomputes per class (not a linear scale) and equals a direct two-class rebuild', () => {
    const r = run('bayview-clinic', TAXABLE_ITC);
    const p = financeAtPrice(r, displayed(r));
    const priced = displayed(r);
    const priceOf = (id) => priced.find((x) => x.key === id).price_usd;
    const E = r.finance.capex_lines.filter((l) => l.itc_tech !== null).reduce((s, l) => s + priceOf(l.id), 0);
    const NE = r.finance.capex_lines.filter((l) => l.itc_tech === null).reduce((s, l) => s + priceOf(l.id), 0);
    expect(p.macrs_classes[0].basis_usd).toBeCloseTo(E - 0.5 * p.itc_usd, 6);
    expect(p.macrs_classes[1].basis_usd).toBeCloseTo(NE, 6);
    const e = macrsSchedule({ basis_usd: E - 0.5 * p.itc_usd, horizon_years: 25 });
    const n = macrsSchedule({ basis_usd: NE, horizon_years: 25, class_years: 7 });
    for (let t = 0; t <= 25; t++) expect(p.macrs_schedule[t]).toBeCloseTo(e[t] + n[t], 6);
    // Not proportional to the cost-basis schedule any more (two classes with different shapes).
    const k = p.depreciable_basis_usd / r.finance.depreciable_basis_usd;
    expect(Math.abs(p.macrs_schedule[1] - k * r.finance.macrs_schedule[1])).toBeGreaterThan(1);
  });
});

describe('REG v3.1 item 2: ITC by technology at the price', () => {
  it('itc_by_tech = basis × rate per technology and sums exactly to itc_usd', () => {
    for (const s of SAMPLE_SITES) {
      for (const ov of [null, TAXABLE_ITC]) {
        const r = run(s.id, ov);
        const p = financeAtPrice(r, displayed(r));
        expect(p.itc_by_tech.map((x) => x.tech)).toEqual(['solar', 'storage']);
        for (const x of p.itc_by_tech) {
          expect(x.itc_usd).toBe(x.basis_usd * x.rate);
          expect(x.rate).toBe(r.finance.itc[x.tech].rate);
        }
        expect(p.itc_by_tech[0].itc_usd + p.itc_by_tech[1].itc_usd).toBe(p.itc_usd);
        // At the cost basis, each technology equals the engine's amount.
        const c = financeAtPrice(r, costLines(r));
        for (const x of c.itc_by_tech) expect(x.itc_usd).toBeCloseTo(r.finance.itc[x.tech].amount_usd, 6);
      }
    }
  });
  it('a rate of 0 stays 0 per technology at any price (Tampa, FEOC not attested)', () => {
    const r = run('tampa-outpatient-real');
    const p = financeAtPrice(r, displayed(r, 0.4));
    expect(p.itc_by_tech.every((x) => x.rate === 0 && x.itc_usd === 0)).toBe(true);
    expect(p.itc_by_tech[0].basis_usd).toBeGreaterThan(0);
  });
});

describe('REG v3.1 item 3: utility-side interconnection line', () => {
  const IC = { capex: { interconnection_usd: { value: 250000, unit: 'USD', source: 'quote' } } };

  it('line appended last, itc_tech null, default 0 (user, V), quote carried', () => {
    expect(CAPEX_LINE_ORDER[CAPEX_LINE_ORDER.length - 1]).toBe('interconnection');
    expect(FINANCE_MODULE_DEFAULTS.interconnection_usd).toMatchObject({ value: 0, unit: 'USD', source: 'user' });
    const f = run('bayview-clinic').finance;
    expect(f.capex_lines.map((l) => l.id)).toEqual([...CAPEX_LINE_ORDER]);
    expect(f.capex_lines.at(-1)).toMatchObject({ id: 'interconnection', qty: 1, cost_usd: 0, source: 'user', itc_tech: null });
    const g = run('bayview-clinic', IC).finance;
    expect(g.capex_lines.at(-1)).toMatchObject({ cost_usd: 250000 });
    expect(g.assumptions.interconnection_usd).toMatchObject({ value: 250000 });
    // Quote provenance reaches the line when buildCapexLines gets the Quantity (index.js unwraps first; see report).
    expect(buildCapexLines({ design: { pv: {}, bess: {}, genset: { source: 'none' } }, capex: { pv_roof_usd_per_wdc: 1.8, pv_carport_adder_usd_per_wdc: 0, bess_usd_per_kwh: 500, genset_usd_per_kw: 700, controls_fraction: 0.15, controls_min_usd: 150000, bess_fire_fraction: 0.05, interconnection_usd: IC.capex.interconnection_usd }, sizes: { pv_kwdc: 10 } }).at(-1)).toMatchObject({ cost_usd: 250000, source: 'quote' });
    expect(run('bayview-clinic', IC).provenance.find((e) => e.key === 'assumptions.capex.interconnection_usd')).toMatchObject({ source: 'quote', label: 'Utility interconnection / upgrade costs' });
    const none = buildCapexLines({ design: { pv: {}, bess: {}, genset: { source: 'none' } }, capex: { pv_roof_usd_per_wdc: 1.8, pv_carport_adder_usd_per_wdc: 0, bess_usd_per_kwh: 500, genset_usd_per_kw: 700, controls_fraction: 0.15, controls_min_usd: 150000, bess_fire_fraction: 0.05, interconnection_usd: 9 }, sizes: {} });
    expect(none.at(-1)).toMatchObject({ qty: 0, cost_usd: 0 }); // no DER, no interconnection
  });

  it('excluded from ITC, in the non-energy class; tax-exempt NPV falls by exactly the amount', () => {
    for (const ov of [null, TAXABLE_ITC]) {
      const a = run('bayview-clinic', ov).finance;
      const b = run('bayview-clinic', ov ? { ...ov, ...IC } : IC).finance;
      expect(b.capex_total_usd - a.capex_total_usd).toBe(250000);
      expect(b.itc.total_usd).toBe(a.itc.total_usd);
      expect(b.capex_lines.find((l) => l.id === 'controls').cost_usd).toBe(a.capex_lines.find((l) => l.id === 'controls').cost_usd);
      expect(b.macrs_classes[0].basis_usd).toBe(a.macrs_classes[0].basis_usd);
      expect(b.macrs_classes[1].basis_usd - a.macrs_classes[1].basis_usd).toBe(250000);
      if (ov === null) expect(a.npv_usd - b.npv_usd).toBeCloseTo(250000, 6);
      else {
        // Taxable: −250,000 + 0.21 × Σ 7-yr deductions discounted at 7 %.
        let sh = 0;
        for (let k = 0; k < 8; k++) sh += 0.21 * 250000 * MACRS_7YR_HY[k] / 1.07 ** (k + 1);
        expect(b.npv_usd - a.npv_usd).toBeCloseTo(-250000 + sh, 4);
      }
    }
  });

  it('priceLines and financeAtPrice accept the interconnection key; ITC at price unchanged by it', () => {
    const r = run('bayview-clinic', { ...TAXABLE_ITC, ...IC });
    const priced = priceLines(r.finance.capex_lines, 0.15).lines;
    expect(priced.find((l) => l.id === 'interconnection').price_usd).toBeCloseTo(287500, 6);
    const lines = displayed(r);
    const p = financeAtPrice(r, lines);
    const p0 = financeAtPrice(run('bayview-clinic', TAXABLE_ITC), displayed(run('bayview-clinic', TAXABLE_ITC)));
    expect(p.itc_usd).toBe(p0.itc_usd);
    expect(p.capex_total_usd - p0.capex_total_usd).toBe(287500);
    expect(() => financeAtPrice(r, lines.filter((l) => l.key !== 'interconnection'))).toThrow(/no price/);
  });

  it('schema: bounds, unit, optional; non_energy_class_years limited to 5 / 7 / 15', () => {
    const base = makeDefaultAssumptions();
    expect(validateAssumptions(base).ok).toBe(true);
    const withIc = (q) => ({ ...base, capex: { ...base.capex, interconnection_usd: q } });
    expect(validateAssumptions(withIc({ value: 250000, unit: 'USD', source: 'quote' })).ok).toBe(true);
    expect(validateAssumptions(withIc({ value: -1, unit: 'USD', source: 'user' })).ok).toBe(false);
    expect(validateAssumptions(withIc({ value: 1, unit: 'USD/kW', source: 'user' })).ok).toBe(false);
    const { interconnection_usd: _x, ...capexNoIc } = base.capex;
    expect(validateAssumptions({ ...base, capex: capexNoIc }).ok).toBe(true);
    const withCls = (v) => ({ ...base, macrs: { ...base.macrs, non_energy_class_years: v } });
    for (const v of [5, 7, 15]) expect(validateAssumptions(withCls(v)).ok).toBe(true);
    for (const v of [10, 0, '7']) expect(validateAssumptions(withCls(v)).ok).toBe(false);
    expect(OPTION_DEFAULTS['assumptions.macrs.non_energy_class_years']).toMatchObject({ value: 7, source: 'user', status: 'V' });
    expect(DEFAULT_LABELS['assumptions.capex.interconnection_usd']).toBe('Utility interconnection / upgrade costs');
  });
});
