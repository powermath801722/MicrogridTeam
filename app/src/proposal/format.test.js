import { describe, it, expect } from 'vitest';
import { formatUsd, formatPct, formatYears, formatTonnes, formatKw, formatKwh, formatAssumptionValue, resolveResultKey, roundTo } from './format.js';
import { makeFixtureResult } from '../content/fixture-result.js';

describe('formatters', () => {
  it('usd whole dollars, grouped, negative', () => {
    expect(formatUsd(1987654)).toBe('$1,987,654');
    expect(formatUsd(-1234.5)).toBe('-$1,235');
    expect(formatUsd(0)).toBe('$0');
  });
  it('pct takes a fraction', () => {
    expect(formatPct(0.12)).toBe('12%');
    expect(formatPct(0.0873)).toBe('8.7%');
    expect(formatPct(0.8765)).toBe('87.7%');
  });
  it('years', () => { expect(formatYears(9.4)).toBe('9.4 years'); expect(formatYears(1)).toBe('1 year'); });
  it('tonnes takes kilograms', () => {
    expect(formatTonnes(5300)).toBe('5.3 t');
    expect(formatTonnes(437000)).toBe('437 t');
    expect(formatTonnes(1043400)).toBe('1,043.4 t');
  });
  it('kW and kWh', () => {
    expect(formatKw(412.5)).toBe('412.5 kW');
    expect(formatKw(175)).toBe('175 kW');
    expect(formatKwh(1234567.8)).toBe('1,234,568 kWh');
    expect(formatKwh(987.5)).toBe('987.5 kWh');
  });
  it('null, undefined, NaN and Infinity give n/a', () => {
    for (const f of [formatUsd, formatPct, formatYears, formatTonnes, formatKw, formatKwh]) {
      expect(f(null)).toBe('n/a');
      expect(f(undefined)).toBe('n/a');
      expect(f(NaN)).toBe('n/a');
      expect(f(Infinity)).toBe('n/a');
    }
  });
  it('roundTo is half-up without float drift', () => {
    expect(roundTo(1.005, 2)).toBe(1.01);
    expect(roundTo(-2.5, 0)).toBe(-3);
  });
});

describe('formatAssumptionValue', () => {
  it('REG v1-feedback #12 keeps small values at full precision', () => {
    expect(formatAssumptionValue(0.000035)).toBe('0.000035');
    expect(formatAssumptionValue(1e-7)).toBe('0.0000001');
    expect(formatAssumptionValue(0.07)).toBe('0.07');
    expect(formatAssumptionValue(0.0123456)).toBe('0.0123456');
    expect(formatAssumptionValue(1234567)).toBe('1,234,567');
    expect(formatAssumptionValue(-1234.5)).toBe('-1,234.5');
    expect(formatAssumptionValue(0.1 + 0.2)).toBe('0.3');
    expect(formatAssumptionValue(NaN)).toBe('n/a');
  });
});

describe('resolveResultKey', () => {
  const r = makeFixtureResult();
  it('resolves nested, boolean and string paths', () => {
    expect(resolveResultKey(r, 'finance.itc.solar.amount_usd')).toBe(210000);
    expect(resolveResultKey(r, 'outage.goal.pass')).toBe(false);
    expect(resolveResultKey(r, 'design.bess.siting')).toBe('outdoor');
  });
  it('resolves numeric array segments', () => {
    expect(resolveResultKey({ a: { b: [{ c: 1 }, { c: 2 }, { c: 3 }] } }, 'a.b.2.c')).toBe(3);
  });
  it('returns undefined for missing paths and bad input, null for a present null', () => {
    expect(resolveResultKey(r, 'finance.nope.x')).toBeUndefined();
    expect(resolveResultKey(r, 'finance.npv_usd.deeper')).toBeUndefined();
    expect(resolveResultKey(null, 'a')).toBeUndefined();
    expect(resolveResultKey({ a: null }, 'a')).toBeNull();
    expect(resolveResultKey({}, 'constructor')).toBeUndefined();
  });
});
