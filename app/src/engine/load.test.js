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
  parseLoadCsv, resolveCriticalLoad, loadStats, describeLoadTier, summarizeLoad, HOURS_PER_YEAR, CSV_MAX_BYTES,
} from './load.js';

const MONTH_START = [0, 744, 1416, 2160, 2880, 3624, 4344, 5088, 5832, 6552, 7296, 8016, 8760];
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function pad(n) { return String(n).padStart(2, '0'); }

/** Build an hourly CSV text for `year` (leap years give 8,784 rows). */
function makeCsv({ year = 2025, siteFn = () => 10, critFn = null, header, eol = '\n', mutate } = {}) {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lines = [header || (critFn ? 'timestamp_lst,site_kw,critical_kw' : 'timestamp_lst,site_kw')];
  let i = 0;
  for (let m = 0; m < 12; m++) {
    const dim = DIM[m] + (m === 1 && leap ? 1 : 0);
    for (let d = 1; d <= dim; d++) {
      for (let h = 0; h < 24; h++) {
        const ts = `${year}-${pad(m + 1)}-${pad(d)} ${pad(h)}:00`;
        lines.push(critFn ? `${ts},${siteFn(i)},${critFn(i)}` : `${ts},${siteFn(i)}`);
        i++;
      }
    }
  }
  if (mutate) mutate(lines);
  return lines.join(eol) + eol;
}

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
    const r = parseLoadCsv(text, { byte_length: text.length });
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(8760);
    expect(r.year).toBe(2025);
    expect(r.critical_kw).not.toBeNull();
    const s = loadStats(r.site_kw);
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

describe('parseLoadCsv', () => {
  it('parses 8,760 hourly rows with critical column', () => {
    const r = parseLoadCsv(makeCsv({ siteFn: (i) => i % 7, critFn: (i) => (i % 7) / 2 }));
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(8760);
    expect(r.year).toBe(2025);
    expect(r.dropped_feb29).toBe(false);
    expect(r.site_kw.length).toBe(8760);
    expect(r.site_kw[8]).toBe(1);
    expect(r.critical_kw[8]).toBe(0.5);
    expect(r.warnings).toEqual([]);
  });

  it('critical column is optional; header case-insensitive; BOM and CRLF tolerated', () => {
    const text = '﻿' + makeCsv({ header: 'Timestamp_LST,SITE_KW', eol: '\r\n' });
    const r = parseLoadCsv(text);
    expect(r.ok).toBe(true);
    expect(r.critical_kw).toBeNull();
  });

  it('leap year (8,784 rows): Feb 29 dropped with a warning, 8,760 kept in order', () => {
    const text = makeCsv({ year: 2024, siteFn: (i) => i }); // value = leap-file row index
    const r = parseLoadCsv(text);
    expect(r.ok).toBe(true);
    expect(r.dropped_feb29).toBe(true);
    expect(r.year).toBe(2024);
    expect(r.warnings.map((x) => x.code)).toEqual(['FEB29_DROPPED']);
    expect(r.warnings[0].severity).toBe('info');
    expect(r.site_kw[1415]).toBe(1415); // Feb 28 23:00
    expect(r.site_kw[1416]).toBe(1440); // Mar 1 00:00 (was row 1440, Feb 29 = rows 1416..1439 dropped)
    expect(r.site_kw[8759]).toBe(8783);
  });

  it('rejects other row counts (including 15-minute data) with CSV_ROW_COUNT', () => {
    const lines = ['timestamp_lst,site_kw'];
    for (let i = 0; i < 35040; i++) lines.push(`2025-01-01 00:00,1`);
    const r = parseLoadCsv(lines.join('\n'));
    expect(r.ok).toBe(false);
    expect(r.errors[0].code).toBe('CSV_ROW_COUNT');
  });

  it('first bad row only, with 1-based data row and file line numbers (non-numeric)', () => {
    const text = makeCsv({ mutate: (l) => { l[5] = '2025-01-01 04:00,abc'; l[9] = '2025-01-01 08:00,xyz'; } });
    const r = parseLoadCsv(text);
    expect(r.ok).toBe(false);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ code: 'CSV_NON_NUMERIC', row: 5, line: 6 });
  });

  it('negative value -> CSV_NEGATIVE', () => {
    const r = parseLoadCsv(makeCsv({ mutate: (l) => { l[3] = '2025-01-01 02:00,-1'; } }));
    expect(r.errors[0]).toMatchObject({ code: 'CSV_NEGATIVE', row: 3, line: 4 });
  });

  it('negative critical value -> CSV_NEGATIVE on the critical path', () => {
    const r = parseLoadCsv(makeCsv({ critFn: () => 1, mutate: (l) => { l[2] = '2025-01-01 01:00,5,-2'; } }));
    expect(r.errors[0]).toMatchObject({ code: 'CSV_NEGATIVE', path: 'site.critical.hourly_kw', row: 2 });
  });

  it('timestamp gap/duplicate -> CSV_GAP', () => {
    const r = parseLoadCsv(makeCsv({ mutate: (l) => { l[11] = l[10]; } }));
    expect(r.errors[0]).toMatchObject({ code: 'CSV_GAP', row: 11, line: 12 });
  });

  it('unparseable timestamp -> CSV_TIMESTAMP', () => {
    const r = parseLoadCsv(makeCsv({ mutate: (l) => { l[4] = 'garbage,5'; } }));
    expect(r.errors[0]).toMatchObject({ code: 'CSV_TIMESTAMP', row: 4 });
  });

  it('value above 100,000 kW -> OUT_OF_RANGE with bound', () => {
    const r = parseLoadCsv(makeCsv({ mutate: (l) => { l[2] = '2025-01-01 01:00,100001'; } }));
    expect(r.errors[0]).toMatchObject({ code: 'OUT_OF_RANGE', bound: { min: 0, max: 100000 } });
  });

  it('byte_length over 10 MB -> CSV_TOO_LARGE before parsing', () => {
    const r = parseLoadCsv('not even parsed', { byte_length: CSV_MAX_BYTES + 1 });
    expect(r.ok).toBe(false);
    expect(r.errors[0].code).toBe('CSV_TOO_LARGE');
  });

  it('missing site_kw header -> REQUIRED; empty file -> CSV_ROW_COUNT', () => {
    expect(parseLoadCsv('timestamp_lst,kw\n').errors[0].code).toBe('REQUIRED');
    expect(parseLoadCsv('').errors[0].code).toBe('CSV_ROW_COUNT');
  });

  it('is deterministic', () => {
    const t = makeCsv({ siteFn: (i) => (i * 7) % 13, critFn: (i) => (i * 3) % 5 });
    expect(parseLoadCsv(t)).toEqual(parseLoadCsv(t));
  });
});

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
});

describe('REG Zed-F8 echoed CSV cells are neutralised and capped', () => {
  it('REG Zed-F8 formula and long cells in error messages', () => {
    const evil = '=HYPERLINK("http://x")' + 'A'.repeat(200);
    const r = parseLoadCsv(makeCsv({ mutate: (l) => { l[5] = '2025-01-01 04:00,' + evil; } }));
    expect(r.ok).toBe(false);
    const e = r.errors[0];
    expect(e.code).toBe('CSV_NON_NUMERIC');
    expect(e.message).toContain("\"'=HYPERLINK");
    expect(e.message.length).toBeLessThan(200);
    expect(e.value.length).toBeLessThanOrEqual(44);
    const t = parseLoadCsv(makeCsv({ mutate: (l) => { l[3] = '@cmd|' + 'B'.repeat(100) + ',5'; } }));
    expect(t.errors[0].code).toBe('CSV_TIMESTAMP');
    expect(t.errors[0].message).toContain("\"'@cmd|");
    expect(t.errors[0].message.length).toBeLessThan(200);
  });
});
