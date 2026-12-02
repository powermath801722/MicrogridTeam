import { describe, it, expect } from 'vitest';
import { roundHalfUp, priceLines, priceBasis, validateMarkup, validateContingency, incentiveLine, stepFor, MARKUP_DEFAULT } from './pricing.js';
import { makeFixtureResult } from '../content/fixture-result.js';

const L = (id, cost_usd, source = 'S16', extra = {}) => ({ id, label: id, cost_usd, source, benchmark_year: 2024, ...extra });

describe('roundHalfUp', () => {
  it('half-up boundaries to $100', () => {
    expect(roundHalfUp(12349.99, 100)).toBe(12300);
    expect(roundHalfUp(12350, 100)).toBe(12400);
    expect(roundHalfUp(12349.5, 100)).toBe(12300);
    expect(roundHalfUp(0, 100)).toBe(0);
  });
  it('$10 steps and float tolerance', () => {
    expect(roundHalfUp(1005, 10)).toBe(1010);
    expect(roundHalfUp(1004.99, 10)).toBe(1000);
    expect(roundHalfUp(100000 * 1.15, 100)).toBe(115000);
  });
  it('rejects bad input', () => { expect(roundHalfUp(NaN, 100)).toBeNaN(); expect(roundHalfUp(5, 0)).toBeNaN(); });
  it('step is $10 under $10,000 and $100 from $10,000', () => { expect(stepFor(9999.99)).toBe(10); expect(stepFor(10000)).toBe(100); });
});

describe('priceLines goldens (REQ-PRO-02/03)', () => {
  it('cost 100,000 at 15% -> 115,000', () => {
    const p = priceLines([L('a', 100000)], 0.15);
    expect(p.lines[0].price_display_usd).toBe(115000);
    expect(p.total_display_usd).toBe(115000);
  });
  it('lines 12,349.99 and 12,350.00 at 0% -> 12,300 and 12,400, total 24,700', () => {
    const p = priceLines([L('a', 12349.99), L('b', 12350)], 0);
    expect(p.lines.map((l) => l.price_display_usd)).toEqual([12300, 12400]);
    expect(p.total_display_usd).toBe(24700);
  });
  it('small lines round to $10; zero line stays zero', () => {
    const p = priceLines([L('s', 4000), L('z', 0)], 0.15);
    expect(p.lines[0].price_usd).toBeCloseTo(4600, 6);
    expect(p.lines[0].price_display_usd).toBe(4600);
    expect(priceLines([L('s', 1000.4)], 0).lines[0].price_display_usd).toBe(1000);
    expect(priceLines([L('s', 1005)], 0).lines[0].price_display_usd).toBe(1010);
    expect(p.lines[1].price_display_usd).toBe(0);
  });
  it('total equals the sum of displayed lines exactly for many cases', () => {
    const lines = Array.from({ length: 25 }, (_, i) => L(`l${i}`, 777.77 * (i + 1) ** 2.3));
    for (const m of [0, 0.07, 0.15, 0.4]) {
      const p = priceLines(lines, m, { contingency: 0.05 });
      expect(p.total_display_usd).toBe(p.lines.reduce((s, l) => s + l.price_display_usd, 0));
    }
  });
  it('rejects markup of -1% and 41%, accepts the bounds', () => {
    expect(() => priceLines([L('a', 1)], -0.01)).toThrow(RangeError);
    expect(() => priceLines([L('a', 1)], 0.41)).toThrow(RangeError);
    expect(validateMarkup(-0.01).ok).toBe(false);
    expect(validateMarkup(0.41).ok).toBe(false);
    expect(validateMarkup(0).ok).toBe(true);
    expect(validateMarkup(0.4).ok).toBe(true);
    expect(validateMarkup('abc').ok).toBe(false);
    expect(validateMarkup(NaN).ok).toBe(false);
    expect(MARKUP_DEFAULT).toBe(0.15);
  });
  it('contingency is an explicit separate line sourced "user"; absent at the default', () => {
    expect(priceLines([L('a', 100000)], 0).lines.some((l) => l.id === 'contingency')).toBe(false);
    const p = priceLines([L('a', 100000)], 0, { contingency: 0.1 });
    const c = p.lines.find((l) => l.id === 'contingency');
    expect(c.cost_usd).toBeCloseTo(10000, 6);
    expect(c.source).toBe('user');
    expect(p.total_display_usd).toBe(110000);
    expect(validateContingency(0.31).ok).toBe(false);
  });
  it('quote lines keep their label and still carry markup', () => {
    const p = priceLines([L('q', 200000, 'quote')], 0.15);
    expect(p.lines[0].basis.kind).toBe('quote');
    expect(p.lines[0].price_display_usd).toBe(230000);
  });
  it('every line has a basis; benchmark shows its [S##]', () => {
    expect(priceBasis({ source: 'S16', benchmark_year: 2024 }).label).toBe('Benchmark [S16], 2024 benchmark');
    expect(priceBasis({ source: 'S16', benchmark_year: null }).label).toBe('Benchmark [S16], benchmark');
    expect(priceBasis({ source: 'user' }).kind).toBe('user');
    expect(priceBasis({}).kind).toBe('unsourced');
  });
  it('does not mutate its input', () => {
    const src = [L('a', 12345)]; const before = JSON.stringify(src);
    priceLines(src, 0.2); expect(JSON.stringify(src)).toBe(before);
  });
});

describe('ITC line', () => {
  it('is separate and the price total is unchanged by it', () => {
    const r = makeFixtureResult();
    const lines = [L('a', 100000)];
    const withItc = priceLines(lines, 0.15).total_display_usd;
    const noItc = makeFixtureResult({ itcEligible: false });
    expect(incentiveLine(r).amount_usd).toBe(480000);
    expect(incentiveLine(noItc).amount_usd).toBe(0);
    expect(priceLines(lines, 0.15).total_display_usd).toBe(withItc);
    expect(incentiveLine(r).label).toMatch(/subject to eligibility/);
    expect(incentiveLine(r).label).toMatch(/not deducted/);
    expect(incentiveLine({}).amount_usd).toBeNull();
  });
});
