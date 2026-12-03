// Unit tests for load.js. Owner: load-resilience-analyst (Amara).
// errors.js is owned by data-schema-engineer and is mocked here with the ADR 0002 §0.5 shape so these tests are self-contained.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

vi.mock('./errors.js', () => ({
  EngineError: class EngineError extends Error {
    constructor(code, path, message, details) {
      super(message || code);
      this.code = code;
      this.path = path;
      this.details = details;
    }
  },
}));

import {
  resolveCriticalLoad, loadStats, describeLoadTier, summarizeLoad, HOURS_PER_YEAR,
} from './load.js';

const MONTH_START = [0, 744, 1416, 2160, 2880, 3624, 4344, 5088, 5832, 6552, 7296, 8016, 8760];
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

describe('loadStats goldens', () => {
  it('constant 10 kW: annual 87,600 kWh, load factor 1, monthly peaks 10', () => {
    const s = loadStats(new Float64Array(HOURS_PER_YEAR).fill(10));
    expect(s.annual_kwh).toBe(87600);
    expect(s.peak_kw).toBe(10);
    expect(s.peak_hour).toBe(0);
    expect(s.average_kw).toBe(10);
    expect(s.min_kw).toBe(10);
    expect(s.load_factor).toBe(1);
    expect(s.monthly_peak_kw).toEqual(new Array(12).fill(10));
  });

  it('daily ramp h%24: hand-computed annual, average, load factor and monthly peaks', () => {
    // one day = 0+1+...+23 = 276 kWh; 365 days = 100,740 kWh; average 11.5 kW; peak 23 kW => LF 0.5
    const kw = new Float64Array(HOURS_PER_YEAR);
    for (let h = 0; h < HOURS_PER_YEAR; h++) kw[h] = h % 24;
    const s = loadStats(kw);
    expect(s.annual_kwh).toBe(100740);
    expect(s.average_kw).toBe(11.5);
    expect(s.peak_kw).toBe(23);
    expect(s.peak_hour).toBe(23); // first maximum
    expect(s.min_kw).toBe(0);
    expect(s.load_factor).toBe(0.5);
    for (let m = 0; m < 12; m++) {
      expect(s.monthly_peak_kw[m]).toBe(23);
      expect(s.monthly_peak_hour[m]).toBe(MONTH_START[m] + 23);
      expect(s.monthly_kwh[m]).toBe(DIM[m] * 276);
    }
  });

  it('a single spike lands in the right month with the right hour', () => {
    const kw = new Float64Array(HOURS_PER_YEAR).fill(1);
    kw[MONTH_START[6] + 100] = 50; // July
    const s = loadStats(kw);
    expect(s.peak_kw).toBe(50);
    expect(s.peak_hour).toBe(MONTH_START[6] + 100);
    expect(s.monthly_peak_kw[6]).toBe(50);
    expect(s.monthly_peak_kw[5]).toBe(1);
  });

  it('sample-site CSV golden (docs/artifacts, 8,760 rows)', () => {
    const p = fileURLToPath(new URL('../../../docs/artifacts/sample-site-load-8760.csv', import.meta.url));
    const text = readFileSync(p, 'utf8');
    // Plain column read (parsing itself is covered by ingest/parseIntervalCsv tests, REQ-DAT-05).
    const rows = text.trim().split('\n').slice(1);
    expect(rows).toHaveLength(8760);
    expect(rows[0].startsWith('2025-')).toBe(true);
    const s = loadStats(Float64Array.from(rows, (l) => Number(l.split(',')[1])));
    expect(s.annual_kwh).toBeCloseTo(GOLDEN.annual_kwh, 6);
    expect(s.peak_kw).toBe(GOLDEN.peak_kw);
    expect(s.peak_hour).toBe(GOLDEN.peak_hour);
    expect(s.load_factor).toBeCloseTo(GOLDEN.load_factor, 12);
  });

  it('rejects wrong length with EngineError LENGTH', () => {
    expect(() => loadStats(new Float64Array(100))).toThrow(expect.objectContaining({ code: 'LENGTH' }));
  });
});

// Independent one-off sum of the sample CSV site_kw column (node, plain loop).
const GOLDEN = { annual_kwh: 1260109.5, peak_kw: 290.8, peak_hour: 4597, load_factor: 0.4946633990314846 };


describe('resolveCriticalLoad', () => {
  const site = new Float64Array(HOURS_PER_YEAR).fill(100);

  it('percent mode (plain number or Quantity)', () => {
    const a = resolveCriticalLoad({ site_kw: site, mode: 'percent', percent: 0.45 });
    const b = resolveCriticalLoad({ site_kw: site, mode: 'percent', percent: { value: 0.45, unit: 'fraction', source: 'user' } });
    expect(a.critical_kw[0]).toBe(45);
    expect(b.critical_kw[8759]).toBe(45);
    expect(a.clipped_hours).toBe(0);
    expect(a.warnings).toEqual([]);
  });

  it('flat_kw mode clips to the site load and warns with the hour count', () => {
    const s = new Float64Array(HOURS_PER_YEAR).fill(100);
    s[10] = 30;
    s[11] = 30;
    const r = resolveCriticalLoad({ site_kw: s, mode: 'flat_kw', flat_kw: 60 });
    expect(r.critical_kw[9]).toBe(60);
    expect(r.critical_kw[10]).toBe(30);
    expect(r.clipped_hours).toBe(2);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ code: 'CRITICAL_CLIPPED', severity: 'warn', module: 'load' });
  });

  it('series mode copies the series and clips (REQ-ENG-04 AC3)', () => {
    const series = new Array(HOURS_PER_YEAR).fill(40);
    series[5] = 500;
    const r = resolveCriticalLoad({ site_kw: site, mode: 'series', hourly_kw: series });
    expect(r.critical_kw[4]).toBe(40);
    expect(r.critical_kw[5]).toBe(100);
    expect(r.clipped_hours).toBe(1);
    expect(series[5]).toBe(500); // input not mutated
  });

  it('missing mode or missing data is an error, never a silent full-load fallback (REQ-ENG-04 AC2)', () => {
    for (const args of [
      { mode: undefined },
      { mode: null },
      { mode: 'percent', percent: null },
      { mode: 'percent', percent: 0 },
      { mode: 'percent', percent: 1.5 },
      { mode: 'flat_kw', flat_kw: null },
      { mode: 'series', hourly_kw: null },
    ]) {
      expect(() => resolveCriticalLoad({ site_kw: site, ...args })).toThrow(expect.objectContaining({ code: 'CRITICAL_LOAD_REQUIRED' }));
    }
  });

  it('wrong series length -> LENGTH', () => {
    expect(() => resolveCriticalLoad({ site_kw: site, mode: 'series', hourly_kw: [1, 2, 3] })).toThrow(expect.objectContaining({ code: 'LENGTH' }));
  });
});

describe('load tier flag', () => {
  it('L1/L2 are not screening; synthetic is', () => {
    expect(describeLoadTier('L1').screening).toBe(false);
    expect(describeLoadTier('L2').screening).toBe(false);
    expect(describeLoadTier('synthetic').screening).toBe(true);
    expect(describeLoadTier('synthetic').tier).toBe('synthetic');
    expect(describeLoadTier('synthetic').label).toBe('Sample or modelled load, not metered at this site (screening estimate)');
  });

  it('L3/L4 and unknown tiers are rejected in v1 (REQ-NEG-02)', () => {
    for (const t of ['L3', 'L4', 'x', undefined]) {
      expect(() => describeLoadTier(t)).toThrow(expect.objectContaining({ code: 'LOAD_TIER' }));
    }
  });

  it('summarizeLoad carries the tier into the bundle', () => {
    const site = new Float64Array(HOURS_PER_YEAR).fill(100);
    const crit = new Float64Array(HOURS_PER_YEAR).fill(40);
    const s = summarizeLoad({ site_kw: site, critical_kw: crit, tier: 'L1' });
    expect(s.tier.tier).toBe('L1');
    expect(s.site.annual_kwh).toBe(876000);
    expect(s.critical_fraction_of_energy).toBeCloseTo(0.4, 12);
  });

  it('REG v1-feedback #13 describeLoadTier rejects non-string tiers and truncates the echo', () => {
    for (const t of [['modelled'], { toString: () => 'L1' }, 1, null]) {
      expect(() => describeLoadTier(t)).toThrow(expect.objectContaining({ code: 'LOAD_TIER' }));
    }
    let err;
    try { describeLoadTier('x'.repeat(500)); } catch (e) { err = e; }
    expect(err.code).toBe('LOAD_TIER');
    expect(err.message).toContain('x'.repeat(40));
    expect(err.message).not.toContain('x'.repeat(41));
  });

  it('REG v1-feedback #13 modelled tier', () => {
    const t = describeLoadTier('modelled');
    expect(t.tier).toBe('modelled');
    expect(t.screening).toBe(true);
    expect(t.label).toBe('Modelled load from public or simulated data, not metered at this site (screening estimate)');
    const site = new Float64Array(HOURS_PER_YEAR).fill(100);
    const crit = new Float64Array(HOURS_PER_YEAR).fill(40);
    const m = summarizeLoad({ site_kw: site, critical_kw: crit, tier: 'modelled' });
    const l1 = summarizeLoad({ site_kw: site, critical_kw: crit, tier: 'L1' });
    expect(m.tier.tier).toBe('modelled');
    expect(m.site).toEqual(l1.site);
    expect(m.critical_fraction_of_energy).toBe(l1.critical_fraction_of_energy);
  });
});
