// finance.test.js: unit tests for src/engine/finance.js (owner: economics-finance-analyst, Ben).
// Every expected value is reconciled to a hand calculation written out in the comments.
// REQ-ECO-01, REQ-ECO-05, REQ-ECO-06, REQ-NEG-08, REQ-NEG-10. Deterministic: no randomness.
import { describe, it, expect } from 'vitest';
import {
  MACRS_5YR_HY, CAPEX_LINE_ORDER, npv, irr, simplePayback, discountedPayback, buildCapexLines,
  checkCapexGuards, macrsSchedule, inverterReplacementYears, runFinance, capexInputWarnings, hasNoOutlay,
  FINANCE_MODULE_DEFAULTS,
} from './finance.js';

const CAPEX_DEFAULTS = Object.freeze({
  pv_roof_usd_per_wdc: 1.8, pv_carport_adder_usd_per_wdc: 0.6, bess_usd_per_kwh: 550, genset_usd_per_kw: 700,
  controls_fraction: 0.15, controls_min_usd: 150000, bess_fire_fraction: 0.05,
});
const OM_DEFAULTS = Object.freeze({ pv_usd_per_kwdc_yr: 18, bess_fraction_capex_yr: 0.025, genset_usd_per_kw_yr: 15, genset_usd_per_kwh: 0.02 });
const NO_ESC = Object.freeze({ electricity: 0, om: 0, fuel: 0 });
const REPL = Object.freeze({ inverter_year: 13, inverter_usd_per_wac: 0.1 });

function yearlyFlat(n, extra = {}) {
  const out = [];
  for (let y = 1; y <= n; y++) out.push({ year: y, bill_savings_usd: 30000, pv_kwh: 150000, bess_replaced: false, genset_fuel_gal: 0, ...extra });
  return out;
}

function pvOnlyLines() {
  // 100 kWdc roof PV: 100,000 Wdc × 1.80 = 180,000. Controls 0.15 × 180,000 = 27,000 (no $150k floor: PV-only cannot island).
  return buildCapexLines({
    design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 0 }, genset: { source: 'none', rated_kw: 0 } },
    capex: CAPEX_DEFAULTS,
    sizes: { pv_kwdc: 100, pv_kwac: 80, bess_kwh_usable: 0, bess_kw: 0, genset_new_kw: 0 },
  });
}

function baseParams(over = {}) {
  return {
    horizon_years: 3, discount_rate: 0.1, tax_rate: 0, escalation: NO_ESC, capex_lines: pvOnlyLines(),
    itc: { solar: { amount_usd: 54000 }, storage: { amount_usd: 0 }, total_usd: 54000, deadline_banner: true },
    macrs: { bonus_enabled: false }, om: OM_DEFAULTS, replacements: REPL, yearly: yearlyFlat(3),
    resilience_value: { enabled: false, usd_per_kwh_unserved: 0 }, unserved_avoided_kwh_per_yr: 0,
    sizes: { pv_kwac: 80 }, fuel: { diesel_usd_per_gal: 5.13, natural_gas_usd_per_gal_equiv: 1.6 },
    ...over,
  };
}

describe('npv (REQ-ECO-06 AC1, AC4)', () => {
  it('hand-calculated 3-year case', () => {
    // −1000 + 500/1.1 + 600/1.21 = (−1210 + 550 + 600)/1.21 = −60/1.21 = −49.586776859504...
    expect(npv(0.1, [-1000, 500, 600])).toBeCloseTo(-60 / 1.21, 9);
  });
  it('discount rate 0 ⇒ NPV = sum of flows', () => {
    expect(npv(0, [-1000, 300, 300, 450.5])).toBeCloseTo(50.5, 12);
  });
  it('flat cash-flow identity: −P + A·(1 − (1+r)^−N)/r', () => {
    // A = 1000, r = 0.07, N = 25. Annuity factor AF = (1 − 1.07^−25)/0.07 = 11.653583...
    const A = 1000;
    const r = 0.07;
    const N = 25;
    const AF = (1 - 1 / 1.07 ** N) / r;
    const flows = [-10000];
    for (let t = 0; t < N; t++) flows.push(A);
    expect(npv(r, flows)).toBeCloseTo(-10000 + A * AF, 6);
  });
});

describe('irr (REQ-ECO-06 AC1, AC2)', () => {
  it('hand-calculated quadratic: −1000, 500, 600', () => {
    // 1000x² − 500x − 600 = 0, x = 1 + i ⇒ x = (500 + √(250000 + 2400000))/2000 = (500 + √2650000)/2000
    // = (500 + 1627.882059…)/2000 = 1.063941… ⇒ IRR = 6.3941 %
    const expected = (500 + Math.sqrt(2650000)) / 2000 - 1;
    expect(irr([-1000, 500, 600])).toBeCloseTo(expected, 9);
  });
  it('textbook: Brealey, Myers & Allen (Principles of Corporate Finance, ch. 5) C0 −4000, C1 +2000, C2 +4000 ⇒ 28.08 %', () => {
    // 4000x² − 2000x − 4000 = 0 ⇒ 2x² − x − 2 = 0 ⇒ x = (1 + √17)/4 = 1.280776… ⇒ IRR = 28.0776 %
    const v = irr([-4000, 2000, 4000]);
    expect(v).toBeCloseTo((1 + Math.sqrt(17)) / 4 - 1, 9);
    expect(v).toBeCloseTo(0.2808, 4);
  });
  it('one-period identity: −100, +110 ⇒ 10 %', () => {
    expect(irr([-100, 110])).toBeCloseTo(0.1, 12);
  });
  it('flat annuity priced at 8 % has IRR 8 %', () => {
    // P = A × AF(8 %, 10) = 1000 × 6.710081… ⇒ IRR = 0.08
    const AF = (1 - 1 / 1.08 ** 10) / 0.08;
    const flows = [-1000 * AF];
    for (let t = 0; t < 10; t++) flows.push(1000);
    expect(irr(flows)).toBeCloseTo(0.08, 9);
  });
  it('NPV at the IRR is ~0', () => {
    const flows = [-207000, 82200, 28200, 28200, 28200, 28200, 28200, 28200, 28200];
    const v = irr(flows);
    expect(v).not.toBeNull();
    expect(Math.abs(npv(v, flows))).toBeLessThan(1e-6);
  });
  it('negative IRR is found (losses): −1000, 400, 400 ⇒ x² ·1000 = 400x + 400', () => {
    // 1000x² − 400x − 400 = 0 ⇒ x = (400 + √(160000 + 1600000))/2000 = (400 + 1326.6499…)/2000 = 0.863325 ⇒ −13.67 %
    expect(irr([-1000, 400, 400])).toBeCloseTo((400 + Math.sqrt(1760000)) / 2000 - 1, 9);
  });
  it('no sign change ⇒ null (all negative, all positive, all zero)', () => {
    expect(irr([-100, -5, -5])).toBeNull();
    expect(irr([100, 5, 5])).toBeNull();
    expect(irr([0, 0, 0])).toBeNull();
  });
});

describe('payback', () => {
  it('simple payback interpolates within the crossing year', () => {
    // cumulative: −1000, −700, −400, −100, +200 ⇒ 3 + 100/300 = 3.3333…
    expect(simplePayback([-1000, 300, 300, 300, 300])).toBeCloseTo(3 + 100 / 300, 12);
  });
  it('discounted payback at 10 %', () => {
    // discounted: 300/1.1 = 272.727, /1.21 = 247.934, /1.331 = 225.394, /1.4641 = 204.904, /1.61051 = 186.276
    // cumulative after year 4: −1000 + 950.960 = −49.040 ⇒ 4 + 49.040/186.276 = 4.2633
    const d = [300 / 1.1, 300 / 1.21, 300 / 1.331, 300 / 1.4641, 300 / 1.61051];
    const after4 = -1000 + d[0] + d[1] + d[2] + d[3];
    expect(discountedPayback(0.1, [-1000, 300, 300, 300, 300, 300])).toBeCloseTo(4 + -after4 / d[4], 9);
    expect(discountedPayback(0.1, [-1000, 300, 300, 300, 300])).toBeNull();
  });
  it('all-negative flows ⇒ never within horizon (REQ-ECO-06 AC2)', () => {
    expect(simplePayback([-100, -1, -1])).toBeNull();
    expect(discountedPayback(0.07, [-100, -1, -1])).toBeNull();
  });
});

describe('buildCapexLines (REQ-ECO-01 AC1, REQ-NEG-10)', () => {
  it('fixed order, each line = table value × size', () => {
    // 400 kWdc carport, 1000 kWh / 250 kW indoor BESS, 200 kW new genset.
    // pv 400,000 × 1.80 = 720,000; adder 400,000 × 0.60 = 240,000; bess 1000 × 550 = 550,000;
    // fire 0.05 × 550,000 = 27,500; genset 200 × 700 = 140,000; DER = 1,677,500; controls 0.15 × DER = 251,625 (> 150k floor)
    const lines = buildCapexLines({
      design: { pv: { mount: 'carport' }, bess: { siting: 'indoor', kw: 250 }, genset: { source: 'new', rated_kw: 200 } },
      capex: CAPEX_DEFAULTS,
      sizes: { pv_kwdc: 400, pv_kwac: 333.33, bess_kwh_usable: 1000, bess_kw: 250, genset_new_kw: 200 },
    });
    expect(lines.map((l) => l.id)).toEqual([...CAPEX_LINE_ORDER]);
    const c = Object.fromEntries(lines.map((l) => [l.id, l.cost_usd]));
    expect(Math.abs(c.pv - 720000)).toBeLessThan(1e-9);
    expect(Math.abs(c.pv_carport_adder - 240000)).toBeLessThan(1e-9);
    expect(Math.abs(c.bess - 550000)).toBeLessThan(1e-9);
    expect(Math.abs(c.bess_fire - 27500)).toBeLessThan(1e-9);
    expect(Math.abs(c.genset - 140000)).toBeLessThan(1e-9);
    expect(Math.abs(c.controls - 251625)).toBeLessThan(1e-9);
    expect(lines.find((l) => l.id === 'pv').itc_tech).toBe('solar');
    expect(lines.find((l) => l.id === 'bess').itc_tech).toBe('storage');
    expect(lines.find((l) => l.id === 'genset').itc_tech).toBeNull();
    expect(lines.find((l) => l.id === 'pv').source).toBe('S16');
    expect(lines.find((l) => l.id === 'pv').benchmark_year).toBe(2024);
  });
  it('controls floor of $150k applies to an islanding design', () => {
    // 100 kWh BESS: 55,000; controls 0.15 × 55,000 = 8,250 < 150,000 ⇒ 150,000
    const lines = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 50 }, genset: { source: 'none', rated_kw: 0 } },
      capex: CAPEX_DEFAULTS, sizes: { pv_kwdc: 0, pv_kwac: 0, bess_kwh_usable: 100, bess_kw: 50, genset_new_kw: 0 },
    });
    expect(lines.find((l) => l.id === 'controls').cost_usd).toBe(150000);
  });
  it('zero design ⇒ zero capex (no orphan controls floor)', () => {
    const lines = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 0 }, genset: { source: 'existing', rated_kw: 150 } },
      capex: CAPEX_DEFAULTS, sizes: { pv_kwdc: 0, pv_kwac: 0, bess_kwh_usable: 0, bess_kw: 0, genset_new_kw: 0 },
    });
    expect(lines.reduce((s, l) => s + l.cost_usd, 0)).toBe(0);
  });
  it('a quote Quantity replaces the benchmark and is labelled quote (REQ-ECO-01 AC4)', () => {
    const lines = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 250 }, genset: { source: 'none' } },
      capex: { ...CAPEX_DEFAULTS, bess_usd_per_kwh: { value: 480, unit: 'USD/kWh', source: 'quote' } },
      sizes: { pv_kwdc: 0, pv_kwac: 0, bess_kwh_usable: 1000, bess_kw: 250, genset_new_kw: 0 },
    });
    const b = lines.find((l) => l.id === 'bess');
    expect(b.cost_usd).toBe(480000);
    expect(b.source).toBe('quote');
    expect(b.benchmark_year).toBeNull();
  });
  it('pack-price guard below $200/kWh installed (REQ-ECO-01 AC2)', () => {
    expect(checkCapexGuards({ capex: { bess_usd_per_kwh: 150 }, bess_kwh_usable: 500 }).map((x) => x.code)).toEqual(['BESS_PACK_PRICE']);
    expect(checkCapexGuards({ capex: { bess_usd_per_kwh: 550 }, bess_kwh_usable: 500 })).toEqual([]);
  });
});

describe('MACRS (REQ-ECO-05)', () => {
  it('table sums to 1', () => {
    expect(MACRS_5YR_HY.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
  it('capex 1,000,000 and ITC 300,000 ⇒ basis 850,000, year-1 = 20 % (AC1)', () => {
    // basis = 1,000,000 − 0.5 × 300,000 = 850,000
    // deductions: 170,000; 272,000; 163,200; 97,920; 97,920; 48,960 (sum 850,000)
    const lines = [{ id: 'pv', qty: 0, cost_usd: 1000000, unit_cost: 0 }];
    const f = runFinance(baseParams({
      horizon_years: 25, tax_rate: 0.21, tax_basis: 'depreciation_shield_only', capex_lines: lines,
      itc: { total_usd: 300000 }, yearly: yearlyFlat(25), sizes: { pv_kwac: 0 },
    }));
    expect(f.depreciable_basis_usd).toBe(850000);
    const expected = [0, 170000, 272000, 163200, 97920, 97920, 48960];
    for (let t = 0; t < expected.length; t++) expect(f.macrs_schedule[t]).toBeCloseTo(expected[t], 6);
    expect(f.macrs_schedule.slice(7).every((x) => x === 0)).toBe(true);
    // Tax shield year 1 = 0.21 × 170,000 = 35,700
    expect(f.cashflows[1].tax_benefit_usd).toBeCloseTo(35700, 6);
    expect(f.bonus_enabled).toBe(false);
  });
  it('ITC 0 ⇒ basis = full capex (AC3)', () => {
    const f = runFinance(baseParams({ tax_rate: 0.21, itc: { total_usd: 0 } }));
    expect(f.depreciable_basis_usd).toBe(207000);
  });
  it('bonus toggle puts the bonus share in year 1 and warns', () => {
    const d = macrsSchedule({ basis_usd: 100, horizon_years: 6, bonus_enabled: true, bonus_fraction: 1 });
    expect(d).toEqual([0, 100, 0, 0, 0, 0, 0]);
    const f = runFinance(baseParams({ tax_rate: 0.21, macrs: { bonus_enabled: true } }));
    expect(f.warnings.map((x) => x.code)).toContain('BONUS_DEPRECIATION_VERIFY');
  });
});

describe('runFinance hand case (tax-exempt, 3 years, 10 %)', () => {
  // capex 207,000 (PV 180,000 + controls 27,000); ITC 54,000 in year 1 (elective pay);
  // O&M 18 × 100 kWdc = 1,800/yr; savings 30,000/yr; no escalation; no fuel; inverter year 13 is outside N=3.
  // net: y0 −207,000; y1 30,000 − 1,800 + 54,000 = 82,200; y2 28,200; y3 28,200
  const f = runFinance(baseParams());
  it('cash flows', () => {
    expect(f.cashflows.map((r) => r.net_usd)).toEqual([-207000, 82200, 28200, 28200]);
    expect(f.cashflows[3].cumulative_usd).toBe(-207000 + 82200 + 28200 + 28200);
    expect(f.cashflows[1].itc_usd).toBe(54000);
    expect(f.cashflows[1].om_usd).toBe(-1800);
    expect(f.tax_status).toBe('tax_exempt');
    expect(f.cashflows.every((r) => r.tax_benefit_usd === 0)).toBe(true);
  });
  it('NPV to the cent', () => {
    // −207,000 + 82,200/1.1 + 28,200/1.21 + 28,200/1.331
    // = −207,000 + 74,727.2727 + 23,305.7851 + 21,187.0774 = −87,779.8648
    expect(f.npv_usd).toBeCloseTo(-207000 + 82200 / 1.1 + 28200 / 1.21 + 28200 / 1.331, 6);
    expect(f.npv_usd).toBeCloseTo(-87779.86, 2);
  });
  it('IRR null-safe and simple payback never within 3 years', () => {
    expect(f.irr).toBeLessThan(0);
    expect(f.simple_payback_years).toBeNull();
  });
  it('LCOE = NPV(costs net of ITC) / NPV(delivered kWh) (REQ-ECO-06 AC5)', () => {
    // costs = 207,000 + (1,800 − 54,000)/1.1 + 1,800/1.21 + 1,800/1.331 = 162,385.4245
    // energy = 150,000 × (0.9090909 + 0.8264463 + 0.7513148 = 2.4868520) = 373,027.799
    // LCOE = 162,385.4245 / 373,027.799 = 0.435317 USD/kWh
    const costs = 207000 + (1800 - 54000) / 1.1 + 1800 / 1.21 + 1800 / 1.331;
    const energy = 150000 * (1 / 1.1 + 1 / 1.21 + 1 / 1.331);
    expect(Math.abs(f.lcoe_usd_per_kwh - costs / energy)).toBeLessThan(1e-9);
    expect(f.lcoe_usd_per_kwh).toBeCloseTo(0.435317, 6);
  });
  it('elective-pay warning for a tax-exempt owner with ITC', () => {
    expect(f.warnings.map((x) => x.code)).toContain('ITC_ELECTIVE_PAY');
  });
});

describe('runFinance escalation, tax, fuel', () => {
  it('bill savings escalate from year-1 rates: year t × (1+e)^(t−1)', () => {
    // 30,000 × 1.02² = 31,212 in year 3; O&M 1,800 × 1.025² = 1,891.125
    const f = runFinance(baseParams({ escalation: { electricity: 0.02, om: 0.025, fuel: 0.03 } }));
    expect(f.cashflows[3].bill_savings_usd).toBeCloseTo(31212, 9);
    expect(f.cashflows[3].om_usd).toBeCloseTo(-1891.125, 9);
  });
  it('after-tax: shield minus tax on the net operating benefit (v3.1 classes: PV 5-yr, controls 7-yr)', () => {
    // tax 0.21; ITC 54,000. Energy (PV) basis 180,000 − 27,000 = 153,000 on 5-yr; controls 27,000 on 7-yr (no ITC reduction).
    // dep1 = 0.20 × 153,000 + 0.1429 × 27,000 = 30,600 + 3,858.3 = 34,458.3
    // tax_benefit1 = 0.21 × (34,458.3 − (30,000 − 1,800)) = 0.21 × 6,258.3 = 1,314.243
    const f = runFinance(baseParams({ tax_rate: 0.21 }));
    expect(f.tax_status).toBe('taxable');
    expect(f.cashflows[1].tax_benefit_usd).toBeCloseTo(1314.243, 9);
    // year 2: dep = 0.32 × 153,000 + 0.2449 × 27,000 = 48,960 + 6,612.3 = 55,572.3 ⇒ 0.21 × (55,572.3 − 28,200) = 5,748.183
    expect(f.cashflows[2].tax_benefit_usd).toBeCloseTo(5748.183, 9);
  });
  it('after-tax with non_energy_class_years 5 reproduces the single-class v3 hand case', () => {
    // basis 207,000 − 27,000 = 180,000 on 5-yr ⇒ dep1 36,000 ⇒ 0.21 × 7,800 = 1,638; dep2 57,600 ⇒ 0.21 × 29,400 = 6,174
    const f = runFinance(baseParams({ tax_rate: 0.21, macrs: { bonus_enabled: false, non_energy_class_years: 5 } }));
    expect(f.cashflows[1].tax_benefit_usd).toBeCloseTo(1638, 9);
    expect(f.cashflows[2].tax_benefit_usd).toBeCloseTo(6174, 9);
  });
  it('tax-exempt status overrides a positive tax rate', () => {
    const f = runFinance(baseParams({ tax_rate: 0.21, tax_status: 'tax_exempt' }));
    expect(f.cashflows.every((r) => r.tax_benefit_usd === 0)).toBe(true);
    expect(f.warnings.map((x) => x.code)).toContain('TAX_EXEMPT_RATE_IGNORED');
  });
  it('fuel cost = incremental gallons × price × fuel escalator', () => {
    // 100 gal after, 40 before ⇒ 60 gal × 5.13 = 307.80 in year 1; × 1.03 = 317.034 in year 2
    const f = runFinance(baseParams({
      escalation: { electricity: 0, om: 0, fuel: 0.03 },
      yearly: yearlyFlat(3, { genset_fuel_gal: 100, genset_fuel_gal_before: 40 }),
    }));
    expect(f.cashflows[1].fuel_usd).toBeCloseTo(-307.8, 9);
    expect(f.cashflows[2].fuel_usd).toBeCloseTo(-317.034, 9);
  });
});

describe('replacements (REQ-ECO-01 AC3, REQ-ENG-06 AC3, REQ-NEG-08)', () => {
  it('inverter years are multiples of inverter_year inside the horizon', () => {
    expect(inverterReplacementYears(13, 25)).toEqual([13]);
    expect(inverterReplacementYears(13, 30)).toEqual([13, 26]);
    expect(inverterReplacementYears(13, 12)).toEqual([]);
  });
  it('25-year run: inverter in year 13, battery in the flagged year only', () => {
    // BESS 1,000 kWh × 550 = 550,000; replaced in year 11 at modules share 0.7 × 550,000 × 1.025^10 × 0.98^10
    //   = 385,000 × 1.2800845 × 0.8170728 = 402,680.07… (Ruth F-6 defaults, status V)
    // Inverter: 80 kWac × 1000 × 0.10 = 8,000 × 1.025^12 = 10,759.11…
    const lines = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 250 }, genset: { source: 'none' } },
      capex: CAPEX_DEFAULTS, sizes: { pv_kwdc: 100, pv_kwac: 80, bess_kwh_usable: 1000, bess_kw: 250, genset_new_kw: 0 },
    });
    const yearly = yearlyFlat(25).map((y) => (y.year === 11 ? { ...y, bess_replaced: true } : y));
    const f = runFinance(baseParams({
      horizon_years: 25, capex_lines: lines, yearly, escalation: { electricity: 0.025, om: 0.025, fuel: 0.025 },
    }));
    const nonzero = f.cashflows.filter((r) => r.replacement_usd !== 0).map((r) => r.year);
    expect(nonzero).toEqual([11, 13]);
    expect(f.cashflows[11].replacement_usd).toBeCloseTo(-550000 * 0.7 * 1.025 ** 10 * 0.98 ** 10, 4);
    expect(f.cashflows[13].replacement_usd).toBeCloseTo(-8000 * 1.025 ** 12, 6);
    expect(f.replacement_years).toEqual({ inverter: [13], bess: [11] });
    expect(f.cashflows).toHaveLength(26);
  });
  it('no PV ⇒ no inverter replacement', () => {
    const lines = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 250 }, genset: { source: 'none' } },
      capex: CAPEX_DEFAULTS, sizes: { pv_kwdc: 0, pv_kwac: 0, bess_kwh_usable: 1000, bess_kw: 250, genset_new_kw: 0 },
    });
    const f = runFinance(baseParams({ horizon_years: 25, capex_lines: lines, itc: null, yearly: yearlyFlat(25), sizes: { pv_kwac: 0 } }));
    expect(f.cashflows.every((r) => r.replacement_usd === 0)).toBe(true);
  });
});

describe('resilience value is separate (REQ-ECO-06 AC3)', () => {
  it('enabling it never changes npv_usd, irr or cash flows', () => {
    const off = runFinance(baseParams());
    const on = runFinance(baseParams({ resilience_value: { enabled: true, usd_per_kwh_unserved: 10 }, unserved_avoided_kwh_per_yr: 1000 }));
    expect(on.npv_usd).toBe(off.npv_usd);
    expect(on.irr).toBe(off.irr);
    expect(on.cashflows).toEqual(off.cashflows);
    // 10,000/yr for 3 years at 10 %: 10,000 × (1/1.1 + 1/1.21 + 1/1.331) = 24,868.52
    expect(on.resilience_value.npv_usd).toBeCloseTo(10000 * (1 / 1.1 + 1 / 1.21 + 1 / 1.331), 6);
    expect(off.resilience_value).toEqual({ enabled: false, npv_usd: null });
  });
});

describe('all-negative project (REQ-ECO-06 AC2)', () => {
  it('IRR n/a and payback never', () => {
    const f = runFinance(baseParams({ itc: null, yearly: yearlyFlat(3, { bill_savings_usd: 0 }) }));
    expect(f.irr).toBeNull();
    expect(f.simple_payback_years).toBeNull();
    expect(f.discounted_payback_years).toBeNull();
  });
});

describe('determinism and purity (ADR §0.4)', () => {
  it('same inputs ⇒ identical JSON; frozen inputs are not mutated', () => {
    const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };
    const p = deepFreeze(baseParams({ horizon_years: 25, yearly: yearlyFlat(25), tax_rate: 0.21 }));
    const a = JSON.stringify(runFinance(p));
    const b = JSON.stringify(runFinance(p));
    expect(a).toBe(b);
    expect(a.includes('NaN') || a.includes('Infinity')).toBe(false);
  });
  it('wrong yearly length throws', () => {
    expect(() => runFinance(baseParams({ yearly: yearlyFlat(2) }))).toThrow();
  });
});

// ─── Fix round v1 (wave-4 review) regression tests ───────────────────────────────────────────────

function bessLines(siting = 'outdoor', capex = CAPEX_DEFAULTS) {
  // 1,000 kWh × 550 = 550,000 BESS; 100 kWdc PV = 180,000.
  return buildCapexLines({
    design: { pv: { mount: 'roof' }, bess: { siting, kw: 250 }, genset: { source: 'none' } },
    capex, sizes: { pv_kwdc: 100, pv_kwac: 80, bess_kwh_usable: 1000, bess_kw: 250, genset_new_kw: 0 },
  });
}
const codes = (f) => f.warnings.map((x) => x.code);

describe('REG Ruth F-6 BESS replacement price path and salvage', () => {
  const NO_TAX = { escalation: NO_ESC, itc: null, sizes: { pv_kwac: 80 } };
  it('REG F-6 replacement = modules fraction × O&M escalator × (1 − d)^(t−1); assumption exposed', () => {
    // year 5, no escalation: 0.7 × 550,000 × 0.98^4 = 385,000 × 0.92236816 = 355,111.74
    const yearly = yearlyFlat(10).map((y) => (y.year === 5 ? { ...y, bess_replaced: true } : y));
    const f = runFinance(baseParams({ ...NO_TAX, horizon_years: 10, yearly, capex_lines: bessLines() }));
    expect(f.cashflows[5].replacement_usd).toBeCloseTo(-385000 * 0.98 ** 4, 6);
    expect(f.assumptions.bess_replacement_cost_fraction).toMatchObject({ value: 0.7, unit: 'fraction', source: 'user' });
    expect(f.assumptions.bess_replacement_price_decline_per_yr).toMatchObject({ value: 0.02, source: 'user' });
    expect(f.assumptions.bess_salvage).toMatchObject({ value: 'straight_line', source: 'user' });
    expect(f.assumptions.bess_replacement_cost_fraction.note).toMatch(/^V:/);
  });
  it('REG F-6 late replacement earns straight-line salvage in year N; none for original equipment', () => {
    // N = 10, replaced in year 9. Original served years 1..8 ⇒ life 8. Replacement used years 9..10 ⇒ 2.
    // cost = 385,000 × 0.98^8 = 385,000 × 0.85076302 = 327,543.76; salvage = cost × (8 − 2)/8 = 245,657.82
    const yearly = yearlyFlat(10).map((y) => (y.year === 9 ? { ...y, bess_replaced: true } : y));
    const f = runFinance(baseParams({ ...NO_TAX, horizon_years: 10, yearly, capex_lines: bessLines() }));
    const cost = 385000 * 0.98 ** 8;
    expect(f.cashflows[10].salvage_usd).toBeCloseTo(cost * 6 / 8, 6);
    expect(f.salvage_usd).toBeCloseTo(cost * 6 / 8, 6);
    expect(f.cashflows.slice(0, 10).every((r) => r.salvage_usd === 0)).toBe(true);
    // net_usd in year N includes the credit (tax-exempt: no tax effect)
    const r10 = f.cashflows[10];
    expect(r10.net_usd).toBeCloseTo(r10.bill_savings_usd + r10.om_usd + r10.fuel_usd + r10.replacement_usd + r10.salvage_usd, 6);
    expect(codes(f)).toContain('BESS_SALVAGE_CREDIT');
    const none = runFinance(baseParams({ ...NO_TAX, horizon_years: 10, yearly: yearlyFlat(10), capex_lines: bessLines() }));
    expect(none.salvage_usd).toBe(0);
    const off = runFinance(baseParams({ ...NO_TAX, horizon_years: 10, yearly, capex_lines: bessLines(), replacements: { ...REPL, bess_salvage: 'none' } }));
    expect(off.salvage_usd).toBe(0);
    expect(off.npv_usd).toBeLessThan(f.npv_usd);
  });
  it('REG F-6 user overrides of fraction and decline are labelled user and used', () => {
    const yearly = yearlyFlat(3).map((y) => (y.year === 2 ? { ...y, bess_replaced: true } : y));
    const f = runFinance(baseParams({ ...NO_TAX, yearly, capex_lines: bessLines(), replacements: { ...REPL, bess_cost_fraction: 1, bess_price_decline_per_yr: 0, bess_salvage: 'none' } }));
    expect(f.cashflows[2].replacement_usd).toBe(-550000);
    expect(() => runFinance(baseParams({ ...NO_TAX, replacements: { ...REPL, bess_salvage: 'magic' } }))).toThrow();
  });
});

describe('REG Ruth F-7 BENCHMARK_STALE', () => {
  it('REG F-7 warns when benchmark_year ≤ analysis_year − 2 (analysis year from assumptions)', () => {
    const lines = bessLines();
    const stale = runFinance(baseParams({ capex_lines: lines, analysis_year: 2026 }));
    const wStale = stale.warnings.find((x) => x.code === 'BENCHMARK_STALE');
    expect(wStale.severity).toBe('warn');
    expect(wStale.message).toMatch(/2024/);
    expect(stale.assumptions.analysis_year).toEqual({ value: 2026, unit: 'yr', source: 'user' });
    // PV-only at 2025: PV 2024 [S16] is not stale (2024 > 2023) but controls 2018 [S50] is.
    const fresh = runFinance(baseParams({ capex_lines: pvOnlyLines(), analysis_year: 2025 }));
    // With controls quoted, only the PV 2024 benchmark remains: stale from analysis year 2026.
    const quoted = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 0 }, genset: { source: 'none' } },
      capex: CAPEX_DEFAULTS, capex_sources: { controls: 'quote' },
      sizes: { pv_kwdc: 100, pv_kwac: 80, bess_kwh_usable: 0, bess_kw: 0, genset_new_kw: 0 },
    });
    expect(codes(runFinance(baseParams({ capex_lines: quoted, analysis_year: 2025 })))).not.toContain('BENCHMARK_STALE');
    expect(codes(runFinance(baseParams({ capex_lines: quoted, analysis_year: 2026 })))).toContain('BENCHMARK_STALE');
    expect(codes(fresh)).toContain('BENCHMARK_STALE'); // controls 2018 [S50]
  });
  it('REG F-7 no analysis year ⇒ info BENCHMARK_AGE_UNCHECKED, never a clock read; bad year throws', () => {
    const f = runFinance(baseParams());
    expect(codes(f)).toContain('BENCHMARK_AGE_UNCHECKED');
    expect(codes(f)).not.toContain('BENCHMARK_STALE');
    expect(() => runFinance(baseParams({ analysis_year: 2026.5 }))).toThrow();
    expect(() => runFinance(baseParams({ analysis_year: 1900 }))).toThrow();
    expect(runFinance(baseParams({ analysis_year: { value: 2026, unit: 'yr', source: 'user' } })).assumptions.analysis_year.value).toBe(2026);
  });
});

describe('REG Ruth F-8 payback null when there is no outlay', () => {
  it('REG F-8 no outlay ⇒ simple and discounted payback null, payback_note no_outlay', () => {
    expect(simplePayback([0, 100, 100])).toBeNull();
    expect(simplePayback([50, 0, 10])).toBeNull();
    expect(discountedPayback(0.07, [0, 100, 100])).toBeNull();
    expect(hasNoOutlay([0, 100, 100])).toBe(true);
    expect(hasNoOutlay([0, -100, 300])).toBe(false);
    const f = runFinance(baseParams({ capex_lines: [], itc: null, sizes: { pv_kwac: 0 } }));
    expect(f.simple_payback_years).toBeNull();
    expect(f.discounted_payback_years).toBeNull();
    expect(f.payback_note).toBe('no_outlay');
  });
  it('REG F-8 a later outlay still pays back; existing interpolation unchanged', () => {
    // cumulative: 0, −100, +100 ⇒ crosses in year 2: 1 + 100/200 = 1.5
    expect(simplePayback([0, -100, 200])).toBeCloseTo(1.5, 12);
    expect(simplePayback([-1000, 300, 300, 300, 300])).toBeCloseTo(3 + 100 / 300, 12);
    expect(runFinance(baseParams()).payback_note).toBe('not_within_horizon');
  });
});

describe('REG Ruth F-9 LCOE genset delta clamped ≥ 0', () => {
  it('REG F-9 genset running less than baseline does not reduce delivered kWh', () => {
    // pv 150,000; genset 100 after vs 600 before ⇒ delta −500 ⇒ clamped to 0 ⇒ same LCOE as no genset data.
    const base = runFinance(baseParams());
    const f = runFinance(baseParams({ yearly: yearlyFlat(3, { genset_kwh: 100, genset_kwh_before: 600 }) }));
    expect(f.lcoe_usd_per_kwh).toBe(base.lcoe_usd_per_kwh);
    const up = runFinance(baseParams({ yearly: yearlyFlat(3, { genset_kwh: 600, genset_kwh_before: 100 }) }));
    // genset delta +500 kWh/yr (O&M +0.02 × 500 = 10/yr) ⇒ energy 150,500/yr; costs as base + 10/yr discounted
    const dfs = 1 / 1.1 + 1 / 1.21 + 1 / 1.331;
    const baseCosts = base.lcoe_usd_per_kwh * 150000 * dfs;
    expect(up.lcoe_usd_per_kwh).toBeCloseTo((baseCosts + 10 * dfs) / (150500 * dfs), 12);
  });
});

describe('REG Grace F-02 BESS fire/detection line for outdoor siting', () => {
  it('REG F-02 outdoor BESS carries a fire/detection line at the outdoor fraction (user, V)', () => {
    // 0.03 × 550,000 = 16,500
    const fire = bessLines('outdoor').find((l) => l.id === 'bess_fire');
    expect(fire.cost_usd).toBeCloseTo(16500, 9);
    expect(fire.siting).toBe('outdoor');
    expect(fire.source).toBe('user');
    expect(fire.itc_tech).toBe('storage');
  });
  it('REG F-02 outdoor fraction 0 ⇒ explicit "scope in vendor quote" warning', () => {
    const lines = bessLines('outdoor', { ...CAPEX_DEFAULTS, bess_fire_fraction_outdoor: 0 });
    expect(lines.find((l) => l.id === 'bess_fire').cost_usd).toBe(0);
    expect(capexInputWarnings({ capex_lines: lines }).map((x) => x.code)).toContain('BESS_FIRE_SCOPE_IN_QUOTE');
    expect(capexInputWarnings({ capex_lines: bessLines('outdoor') }).map((x) => x.code)).not.toContain('BESS_FIRE_SCOPE_IN_QUOTE');
  });
});

describe('REG Grace F-10 isolation device / transfer switch line', () => {
  it('REG F-10 islanding design has a separate isolation_device line; PV-only has qty 0', () => {
    const lines = bessLines();
    const iso = lines.find((l) => l.id === 'isolation_device');
    expect(iso).toMatchObject({ qty: 1, cost_usd: 0, source: 'user', itc_tech: null });
    expect(capexInputWarnings({ capex_lines: lines }).map((x) => x.code)).toContain('ISOLATION_DEVICE_IN_CONTROLS');
    expect(pvOnlyLines().find((l) => l.id === 'isolation_device').qty).toBe(0);
  });
  it('REG F-10 a quoted isolation device is priced, labelled quote, and not in the controls fraction base', () => {
    const lines = bessLines('outdoor', { ...CAPEX_DEFAULTS, isolation_device_usd: { value: 85000, unit: 'USD', source: 'quote' } });
    const iso = lines.find((l) => l.id === 'isolation_device');
    expect(iso.cost_usd).toBe(85000);
    expect(iso.source).toBe('quote');
    // DER = 180,000 + 550,000 + 16,500 = 746,500; controls 0.15 × 746,500 = 111,975 < 150,000 floor ⇒ 150,000
    expect(lines.find((l) => l.id === 'controls').qty).toBeCloseTo(746500, 9);
    expect(capexInputWarnings({ capex_lines: lines }).map((x) => x.code)).not.toContain('ISOLATION_DEVICE_IN_CONTROLS');
  });
});

describe('REG Grace F-13 BESS fire fraction source is user (V)', () => {
  it('REG F-13 indoor fire line source is user when a plain number is passed; exposed in assumptions', () => {
    const lines = bessLines('indoor');
    const fire = lines.find((l) => l.id === 'bess_fire');
    expect(fire.source).toBe('user');
    expect(fire.cost_usd).toBeCloseTo(27500, 9);
    const f = runFinance(baseParams({ capex_lines: lines }));
    expect(f.assumptions.bess_fire_fraction).toMatchObject({ value: 0.05, source: 'user', siting: 'indoor' });
  });
});

describe('REG Zed F9 PV installed-price floor', () => {
  it('REG F9 PV below the user/V floor warns; normal price does not', () => {
    expect(FINANCE_MODULE_DEFAULTS.pv_price_floor_usd_per_wdc).toMatchObject({ value: 1.0, source: 'user' });
    const cheap = buildCapexLines({
      design: { pv: { mount: 'roof' }, bess: { siting: 'outdoor', kw: 0 }, genset: { source: 'none' } },
      capex: { ...CAPEX_DEFAULTS, pv_roof_usd_per_wdc: 0.3 }, sizes: { pv_kwdc: 100, pv_kwac: 80, bess_kwh_usable: 0, bess_kw: 0, genset_new_kw: 0 },
    });
    expect(codes(runFinance(baseParams({ capex_lines: cheap, itc: null })))).toContain('PV_PRICE_BELOW_FLOOR');
    expect(codes(runFinance(baseParams()))).not.toContain('PV_PRICE_BELOW_FLOOR');
  });
});

describe('REG tax_status assumption (Ruth F-4 support)', () => {
  it('REG tax_status accepts plain or Quantity values and rejects unknown ones', () => {
    expect(runFinance(baseParams({ tax_rate: 0.21, tax_status: { value: 'tax_exempt', unit: 'enum', source: 'user' } })).tax_status).toBe('tax_exempt');
    expect(runFinance(baseParams({ tax_rate: 0.21, tax_status: 'taxable' })).tax_status).toBe('taxable');
    expect(runFinance(baseParams({ tax_rate: 0.21, tax_status: null })).tax_status).toBe('taxable');
    expect(() => runFinance(baseParams({ tax_status: 'nonprofit' }))).toThrow();
  });
  it('REG taxable owner: salvage credit is taxed like income', () => {
    const yearly = yearlyFlat(10).map((y) => (y.year === 9 ? { ...y, bess_replaced: true } : y));
    const p = { horizon_years: 10, yearly, capex_lines: bessLines(), itc: null, escalation: NO_ESC, tax_rate: 0.21, tax_status: 'taxable' };
    const on = runFinance(baseParams(p));
    const off = runFinance(baseParams({ ...p, replacements: { ...REPL, bess_salvage: 'none' } }));
    expect(on.cashflows[10].tax_benefit_usd - off.cashflows[10].tax_benefit_usd).toBeCloseTo(-0.21 * on.salvage_usd, 6);
    expect(on.cashflows[10].net_usd - off.cashflows[10].net_usd).toBeCloseTo(0.79 * on.salvage_usd, 6);
  });
});
