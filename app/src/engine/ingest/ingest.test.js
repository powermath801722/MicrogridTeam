import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseIntervalCsv as parseStrict, LENIENT_MAX_GAP_FRACTION, toSiteLoad, calendarYearFor, neutralizeFormula, CSV_MAX_ROWS } from './index.js';
import { tokenize, detectDelimiter, utf8Length } from './csv.js';
import { loadSampleSite } from '../../data/sample-site/index.js';
import { validateSite } from '../schema.js';

const DIM = (y) => [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const p2 = (n) => String(n).padStart(2, '0');
// minute-of-year -> 'YYYY-MM-DD HH:MM'
function fmt(year, min) {
  let day = Math.floor(min / 1440);
  const r = min % 1440;
  let m = 0;
  const dim = DIM(year);
  while (day >= dim[m]) { day -= dim[m]; m += 1; }
  return `${year}-${p2(m + 1)}-${p2(day + 1)} ${p2(Math.floor(r / 60))}:${p2(r % 60)}`;
}
const val = (h) => Math.round((50 + (h % 24) * 3 + Math.floor(h / 24) % 7) * 10) / 10; // deterministic ramp
function hourlyCsv({ year = 2025, header = 'timestamp_lst,site_kw,critical_kw', crit = true, mutate } = {}) {
  const n = DIM(year).reduce((a, b) => a + b, 0) * 24;
  const lines = [header];
  for (let h = 0; h < n; h += 1) {
    let row = [fmt(year, h * 60), val(h), crit ? val(h) / 2 : undefined].filter((x) => x !== undefined);
    if (mutate) {
      const m = mutate(row, h);
      if (m === 'DROP') continue;
      if (m) row = m;
    }
    lines.push(row.join(','));
  }
  return lines.join('\n') + '\n';
}
const err = (r) => r.errors[0];
// Gap-filling tests opt in to leniency; the default is strict (D2).
const parseIntervalCsv = (text, opts = {}) => parseStrict(text, { max_gap_fraction: LENIENT_MAX_GAP_FRACTION, ...opts });
const strictParse = parseStrict;

describe('hourly happy path', () => {
  it('parses a full hourly year to exactly 8,760 values (REQ-DAT-02 AC1)', () => {
    const r = parseIntervalCsv(hourlyCsv());
    expect(r.ok).toBe(true);
    expect(r.rows).toBe(8760);
    expect(r.site_kw).toBeInstanceOf(Float64Array);
    expect(r.site_kw.length).toBe(8760);
    expect(r.critical_kw.length).toBe(8760);
    expect(r.site_kw[100]).toBe(val(100));
    expect(r.critical_kw[100]).toBe(val(100) / 2);
    expect(r.year).toBe(2025);
    expect(r.calendar_year).toBe(2025);
    expect(r.dropped_feb29).toBe(false);
    expect(r.interval_minutes).toBe(60);
    expect(r.suggested_tier).toBe('L1');
    expect(r.warnings.find((w) => w.severity === 'block')).toBeUndefined();
  });
  it('critical column is optional', () => {
    const r = parseIntervalCsv(hourlyCsv({ crit: false, header: 'timestamp_lst,site_kw' }));
    expect(r.ok).toBe(true);
    expect(r.critical_kw).toBeNull();
  });
  it('headers are case-insensitive; BOM, CRLF, semicolons and quotes are handled', () => {
    const csv = '﻿' + hourlyCsv({ header: 'Timestamp_LST;SITE_KW;Critical_kW' }).replace(/,/g, ';').replace(/\n/g, '\r\n');
    const r = parseIntervalCsv(csv);
    expect(r.ok).toBe(true);
    const q = hourlyCsv().split('\n').map((l, i) => (i === 0 ? l : l.replace(/^([^,]+)/, '"$1"'))).join('\n');
    expect(parseIntervalCsv(q).ok).toBe(true);
  });
  it('the docs/artifacts Bayview CSV round-trips into the bundled sample site (REQ-DAT-03 AC2)', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const text = readFileSync(resolve(here, '../../../../docs/artifacts/sample-site-load-8760.csv'), 'utf8');
    const r = parseIntervalCsv(text);
    expect(r.ok).toBe(true);
    const { site } = loadSampleSite('bayview-clinic');
    expect(Array.from(r.site_kw)).toEqual(site.load.hourly_kw);
    expect(Array.from(r.critical_kw)).toEqual(site.critical.hourly_kw);
    const sum = r.site_kw.reduce((a, b) => a + b, 0);
    expect(Math.abs(sum / 1.26e6 - 1)).toBeLessThan(0.02);
    expect(Math.abs(Math.max(...r.site_kw) / 291 - 1)).toBeLessThan(0.02);
  });
  it('toSiteLoad produces a Site fragment that validates, tier L1', () => {
    const r = parseIntervalCsv(hourlyCsv());
    const frag = toSiteLoad(r, { source_label: 'upload' });
    const { site } = loadSampleSite('bayview-clinic');
    Object.assign(site, { load: frag.load });
    site.critical = { mode: 'series', percent: null, flat_kw: null, hourly_kw: frag.critical_hourly_kw };
    expect(frag.load.tier).toBe('L1');
    expect(validateSite(site)).toEqual({ ok: true });
  });
  it('is deterministic', () => {
    const t = hourlyCsv();
    expect(JSON.stringify(parseIntervalCsv(t))).toBe(JSON.stringify(parseIntervalCsv(t)));
  });
});

describe('sub-hourly data and units', () => {
  const sub = (stepMin, unit) => {
    const n = (365 * 24 * 60) / stepMin;
    const lines = [`timestamp_lst,site_${unit}`];
    for (let i = 0; i < n; i += 1) {
      const kw = 100 + (i % (60 / stepMin)) * 4; // varies inside the hour
      lines.push(`${fmt(2025, i * stepMin)},${unit === 'kw' ? kw : kw * (stepMin / 60)}`);
    }
    return lines.join('\n');
  };
  it('15-minute kW is averaged to hourly', () => {
    const r = parseIntervalCsv(sub(15, 'kw'));
    expect(r.ok).toBe(true);
    expect(r.interval_minutes).toBe(15);
    expect(r.site_kw[0]).toBeCloseTo(106, 10); // mean(100,104,108,112)
    expect(r.warnings.map((w) => w.code)).toContain('CSV_RESAMPLED_TO_HOURLY');
  });
  it('15-minute kWh converts to the same kW', () => {
    const a = parseIntervalCsv(sub(15, 'kw'));
    const b = parseIntervalCsv(sub(15, 'kwh'));
    expect(b.ok).toBe(true);
    for (let h = 0; h < 8760; h += 997) expect(b.site_kw[h]).toBeCloseTo(a.site_kw[h], 9);
    expect(b.site_unit).toBe('kWh');
  });
  it('30-minute data works; hourly kWh equals kW numerically (ADR 0.1)', () => {
    expect(parseIntervalCsv(sub(30, 'kw')).site_kw[0]).toBeCloseTo(102, 10);
    const h = parseIntervalCsv(hourlyCsv({ header: 'timestamp_lst,site_kwh,critical_kwh' }));
    expect(h.site_kw[7]).toBe(val(7));
  });
  it('an unsupported interval is rejected', () => {
    const lines = ['timestamp_lst,site_kw'];
    for (let i = 0; i < 100; i += 1) lines.push(`${fmt(2025, i * 20)},5`);
    expect(err(parseIntervalCsv(lines.join('\n'))).code).toBe('CSV_INTERVAL');
  });
  it('end-stamped intervals shift to hour-beginning', () => {
    const lines = ['timestamp,site_kw'];
    for (let h = 0; h < 8760; h += 1) lines.push(`${fmt(2025, (h + 1) * 60 === 525600 ? 525600 - 0 : (h + 1) * 60).replace(/^2025-13.*/, '')},${val(h)}`);
    lines[lines.length - 1] = `2026-01-01 00:00,${val(8759)}`;
    const r = parseIntervalCsv(lines.join('\n'), { timestamp_convention: 'end' });
    expect(r.ok).toBe(true);
    expect(r.site_kw[0]).toBe(val(0));
    expect(r.site_kw[8759]).toBe(val(8759));
  });
});

describe('hard failures with row numbers', () => {
  it('non-numeric at data row 4,321 names the row (REQ-DAT-02 AC2)', () => {
    const r = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 4320 ? [row[0], 'abc', row[2]] : null) }));
    expect(r.ok).toBe(false);
    expect(err(r)).toMatchObject({ code: 'CSV_NON_NUMERIC', row: 4321, line: 4322 });
    expect(err(r).message).toMatch(/Row 4321/);
  });
  it('NaN / Infinity / thousands separators / units are non-numeric', () => {
    for (const bad of ['NaN', 'Infinity', '1,234', '12 kW', '1e999x', '0x10']) {
      const csv = `timestamp_lst,site_kw\n2025-01-01 00:00,"${bad}"\n2025-01-01 01:00,5\n`;
      expect(err(parseIntervalCsv(csv)).code).toBe('CSV_NON_NUMERIC');
    }
  });
  it('1e999 overflows to Infinity and is rejected', () => {
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n2025-01-01 00:00,1e999\n2025-01-01 01:00,5\n')).code).toBe('CSV_NON_NUMERIC');
  });
  it('negative values', () => {
    const r = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 9 ? [row[0], '-0.5', row[2]] : null) }));
    expect(err(r)).toMatchObject({ code: 'CSV_NEGATIVE', row: 10 });
  });
  it('empty cell in a present row is a hard failure, never filled', () => {
    const r = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 3 ? [row[0], '', row[2]] : null) }));
    expect(err(r)).toMatchObject({ code: 'CSV_NON_NUMERIC', row: 4 });
  });
  it('value above 100,000 kW', () => {
    const r = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 2 ? [row[0], '100001', row[2]] : null) }));
    expect(err(r)).toMatchObject({ code: 'OUT_OF_RANGE', row: 3 });
  });
  it('kWh values that exceed 100,000 kW once converted from 15-minute energy', () => {
    const csv = 'timestamp_lst,site_kwh\n2025-01-01 00:00,30000\n2025-01-01 00:15,1\n2025-01-01 00:30,1\n2025-01-01 00:45,1\n';
    expect(err(parseIntervalCsv(csv)).code).toBe('OUT_OF_RANGE');
  });
  it('bad timestamp, seconds, UTC offsets', () => {
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\nnot a date,5\n2025-01-01 01:00,5\n')).code).toBe('CSV_TIMESTAMP');
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n2025-01-01 00:00:30,5\n2025-01-01 01:00,5\n')).code).toBe('CSV_TIMESTAMP');
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n2025-01-01T00:00:00Z,5\n2025-01-01 01:00,5\n')).code).toBe('CSV_TIMESTAMP');
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n2025-02-30 00:00,5\n2025-01-01 01:00,5\n')).code).toBe('CSV_TIMESTAMP');
  });
  it('US M/D/YYYY with AM/PM timestamps parse', () => {
    const lines = ['timestamp_lst,site_kw'];
    for (let h = 0; h < 8760; h += 1) {
      const t = fmt(2025, h * 60);
      const [d, hm] = t.split(' ');
      const [y, mo, da] = d.split('-').map(Number);
      const hh = Number(hm.slice(0, 2));
      const ap = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      lines.push(`${mo}/${da}/${y} ${h12}:${hm.slice(3)} ${ap},${val(h)}`);
    }
    const r = parseIntervalCsv(lines.join('\n'));
    expect(r.ok).toBe(true);
    expect(r.site_kw[13]).toBe(val(13));
  });
  it('missing / duplicate columns', () => {
    expect(err(parseIntervalCsv('timestamp_lst,foo\n2025-01-01 00:00,5\n')).code).toBe('CSV_COLUMNS');
    expect(err(parseIntervalCsv('site_kw,foo\n5,5\n')).code).toBe('CSV_COLUMNS');
    expect(err(parseIntervalCsv('timestamp_lst,site_kw,load_kw\n2025-01-01 00:00,5,5\n')).code).toBe('CSV_COLUMNS');
  });
  it('short row, empty file, unterminated quote', () => {
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n2025-01-01 00:00\n')).code).toBe('CSV_ROW_SHAPE');
    expect(err(parseIntervalCsv('')).code).toBe('CSV_EMPTY');
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n"2025-01-01 00:00,5\n')).code).toBe('CSV_PARSE');
  });
  it('duplicate and out-of-order timestamps in a local-standard-time file', () => {
    const dup = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 100 ? [fmt(2025, 99 * 60), row[1], row[2]] : null) }));
    expect(err(dup)).toMatchObject({ code: 'CSV_DUPLICATE', row: 101 });
    const back = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 100 ? [fmt(2025, 50 * 60), row[1], row[2]] : null) }));
    expect(err(back)).toMatchObject({ code: 'CSV_NON_MONOTONIC', row: 101 });
  });
  it('data from two calendar years is rejected', () => {
    const r = parseIntervalCsv(hourlyCsv({ mutate: (row, h) => (h === 8000 ? ['2026-01-01 00:00', row[1], row[2]] : null) }));
    expect(err(r).code).toBe('CSV_YEAR');
  });
});

describe('size and row bounds (REQ-SEC-03)', () => {
  it('a file over 10 MB is rejected before parsing', () => {
    const r = parseIntervalCsv('not even csv', { byte_length: 10 * 1024 * 1024 + 1 });
    expect(r.ok).toBe(false);
    expect(err(r).code).toBe('CSV_TOO_LARGE');
  });
  it('byte size is computed from the text when not supplied', () => {
    expect(utf8Length('aé€😀')).toBe(1 + 2 + 3 + 4);
    const big = 'a'.repeat(10 * 1024 * 1024 + 1);
    expect(err(parseIntervalCsv(big)).code).toBe('CSV_TOO_LARGE');
  });
  it('more rows than a leap year of 15-minute data stops early', () => {
    const lines = ['timestamp_lst,site_kw'];
    for (let i = 0; i < CSV_MAX_ROWS + 5; i += 1) lines.push('2025-01-01 00:00,1');
    expect(err(parseIntervalCsv(lines.join('\n'))).code).toBe('CSV_TOO_MANY_ROWS');
  });
});

describe('leap years', () => {
  it('8,784 rows: Feb 29 is dropped with a warning, output is 8,760 and shifted after Feb 28', () => {
    const r = parseIntervalCsv(hourlyCsv({ year: 2024 }));
    expect(r.ok).toBe(true);
    expect(r.dropped_feb29).toBe(true);
    expect(r.year).toBe(2024);
    expect(r.calendar_year % 4 === 0 && r.calendar_year % 100 !== 0).toBe(false);
    expect(r.warnings.map((w) => w.code)).toContain('CSV_LEAP_DAY_DROPPED');
    const feb28_23 = 58 * 24 + 23;
    expect(r.site_kw[feb28_23]).toBe(val(feb28_23));
    expect(r.site_kw[59 * 24]).toBe(val(60 * 24)); // Mar 1 00:00 follows Feb 28 23:00; leap day removed
  });
  it('calendarYearFor keeps non-leap years and aligns March weekdays for leap years', () => {
    expect(calendarYearFor(2025)).toBe(2025);
    expect(calendarYearFor(2024)).toBe(2019); // Jan 1 2019 is a Tuesday: Mar 1 2019 and Mar 1 2024 are both Fridays
    expect(calendarYearFor(2020)).not.toBe(2020);
  });
});

describe('missing hours', () => {
  const dropHours = (set) => hourlyCsv({ mutate: (row, h) => (set.has(h) ? 'DROP' : null) });
  it('a small gap is interpolated with a warning', () => {
    const r = parseIntervalCsv(dropHours(new Set([500, 501, 502])));
    expect(r.ok).toBe(true);
    expect(r.filled_hours).toBe(3);
    expect(r.warnings.map((w) => w.code)).toContain('CSV_GAPS_FILLED');
    const a = val(499); const b = val(503);
    expect(r.site_kw[500]).toBeCloseTo(a + (b - a) / 4, 10);
    expect(r.site_kw[502]).toBeCloseTo(a + (3 * (b - a)) / 4, 10);
  });
  it('leading and trailing gaps hold the nearest value', () => {
    const r = parseIntervalCsv(dropHours(new Set([0, 1, 8759])));
    expect(r.ok).toBe(true);
    expect(r.site_kw[0]).toBe(val(2));
    expect(r.site_kw[8759]).toBe(val(8758));
  });
  it('a single run longer than max_gap_hours fails with a row number', () => {
    const set = new Set(); for (let h = 2000; h < 2010; h += 1) set.add(h);
    const r = parseIntervalCsv(dropHours(set));
    expect(err(r).code).toBe('CSV_GAP');
    expect(err(r).row).toBe(2000);
    expect(err(r).message).toMatch(/10 consecutive hours/);
  });
  it('more than 2 percent missing fails with CSV_ROW_COUNT', () => {
    const set = new Set(); for (let h = 0; h < 8760; h += 5) set.add(h); // 20 %
    expect(err(parseIntervalCsv(dropHours(set))).code).toBe('CSV_ROW_COUNT');
  });
  it('a half-year file fails', () => {
    const lines = hourlyCsv().split('\n').slice(0, 4000);
    expect(err(parseIntervalCsv(lines.join('\n'))).code).toBe('CSV_ROW_COUNT');
  });
  it('max_gap_fraction 0 makes any gap a failure', () => {
    expect(parseIntervalCsv(dropHours(new Set([10])), { max_gap_fraction: 0 }).ok).toBe(false);
  });
  it('a missing 15-minute sub-interval makes its hour missing', () => {
    const lines = ['timestamp_lst,site_kw'];
    for (let i = 0; i < 365 * 96; i += 1) if (i !== 1000) lines.push(`${fmt(2025, i * 15)},10`);
    const r = parseIntervalCsv(lines.join('\n'));
    expect(r.ok).toBe(true);
    expect(r.filled_hours).toBe(1);
  });
});

describe('daylight saving time (local clock export)', () => {
  // DST 2025 (US): starts Sun Mar 9 02:00 (clock jumps to 03:00), ends Sun Nov 2 02:00 (clock repeats 01:00)
  const startLst = (31 + 28 + 8) * 24 + 2; // Mar 9 02:00 LST
  const endLst = (31 + 28 + 31 + 30 + 31 + 30 + 31 + 31 + 30 + 31 + 1) * 24 + 1; // Nov 2 01:00 LST
  const localCsv = (header = 'timestamp,site_kw') => {
    const lines = [header];
    for (let h = 0; h < 8760; h += 1) {
      const dst = h >= startLst && h < endLst;
      lines.push(`${fmt(2025, (h + (dst ? 1 : 0)) * 60)},${val(h)}`);
    }
    return lines.join('\n');
  };
  it('the fixture really has a gap and a duplicate', () => {
    const t = localCsv().split('\n');
    expect(t).toContain(`2025-03-09 01:00,${val(startLst - 1)}`);
    expect(t.filter((l) => l.startsWith('2025-11-02 01:00')).length).toBe(2);
    expect(t.some((l) => l.startsWith('2025-03-09 02:00'))).toBe(false);
  });
  it('gap and duplicate are converted to local standard time', () => {
    const r = parseIntervalCsv(localCsv());
    expect(r.ok).toBe(true);
    expect(r.time_basis).toBe('local');
    expect(r.dst).toEqual({ spring_forward_row: startLst + 1, fall_back_row: endLst + 1 });
    expect(r.warnings.map((w) => w.code)).toContain('CSV_DST_CONVERTED');
    expect(r.filled_hours).toBe(0);
    for (const h of [0, startLst - 1, startLst, startLst + 1, 4000, endLst - 1, endLst, endLst + 1, 8759]) expect(r.site_kw[h]).toBe(val(h));
  });
  it('the same duplicate under timestamp_lst is a hard error (no DST in LST data)', () => {
    const r = parseIntervalCsv(localCsv('timestamp_lst,site_kw'));
    expect(r.ok).toBe(false);
    expect(['CSV_DUPLICATE', 'CSV_NON_MONOTONIC']).toContain(err(r).code);
  });
  it('a one-hour data gap that is not a Sunday 02:00 is not mistaken for DST', () => {
    const lines = hourlyCsv({ header: 'timestamp,site_kw', crit: false }).split('\n');
    const r = parseIntervalCsv(lines.filter((l) => !l.startsWith('2025-07-10 02:00')).join('\n'));
    expect(r.ok).toBe(true);
    expect(r.dst).toBeNull();
    expect(r.filled_hours).toBe(1);
  });
  it('a local file with no transition is treated as standard time with an info note', () => {
    const r = parseIntervalCsv(hourlyCsv({ header: 'timestamp,site_kw,critical_kw' }));
    expect(r.warnings.map((w) => w.code)).toContain('CSV_LOCAL_TIME_ASSUMED_STANDARD');
  });
});

describe('formula injection (cells are data)', () => {
  it.each(['=1+1', '+SUM(A1)', '@cmd', '-2+3', '=HYPERLINK("http://x","y")', '\t=1'])('%s is rejected as text, never evaluated', (cell) => {
    const csv = `timestamp_lst,site_kw\n2025-01-01 00:00,"${cell.replace(/"/g, '""')}"\n2025-01-01 01:00,5\n`;
    const r = parseIntervalCsv(csv);
    expect(r.ok).toBe(false);
    expect(err(r).row).toBe(1);
    expect(['CSV_NON_NUMERIC', 'CSV_NEGATIVE']).toContain(err(r).code);
    if (err(r).code === 'CSV_NON_NUMERIC') expect(typeof err(r).value).toBe('string');
  });
  it('echoed cell text is neutralised and bounded', () => {
    const r = parseIntervalCsv('timestamp_lst,site_kw\n2025-01-01 00:00,=cmd|\' /C calc\'!A0' + 'x'.repeat(500) + '\n2025-01-01 01:00,5\n');
    expect(err(r).value.startsWith("'")).toBe(true);
    expect(err(r).value.length).toBeLessThan(60);
    expect(err(r).message).toMatch(/formula/);
    expect(neutralizeFormula('=1')).toBe("'=1");
    expect(neutralizeFormula('ok')).toBe('ok');
  });
  it('a formula in the timestamp or header position is just a bad timestamp / column', () => {
    expect(err(parseIntervalCsv('timestamp_lst,site_kw\n=NOW(),5\n2025-01-01 01:00,5\n')).code).toBe('CSV_TIMESTAMP');
    expect(err(parseIntervalCsv('=timestamp_lst,site_kw\n2025-01-01 00:00,5\n')).code).toBe('CSV_COLUMNS');
  });
  it('the module never uses eval or Function', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const f of ['index.js', 'csv.js']) {
      const src = readFileSync(resolve(here, f), 'utf8').replace(/\/\/.*$/gm, '');
      expect(src).not.toMatch(/\beval\s*\(|new Function|Date\.now|Math\.random|\bfetch\s*\(/);
    }
  });
});

describe('tokenizer', () => {
  it('handles quotes, escaped quotes, embedded newlines and blank lines', () => {
    const t = tokenize('a,b\n\n"x,1","he said ""hi"""\n"l1\nl2",3\n', ',', 100);
    expect(t.rows.map((r) => r.cells)).toEqual([['a', 'b'], ['x,1', 'he said "hi"'], ['l1\nl2', '3']]);
    expect(t.rows[1].line).toBe(3);
    expect(t.rows[2].line).toBe(4);
  });
  it('detects the delimiter', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(detectDelimiter('a,b')).toBe(',');
  });
});

describe('REG D2 strict default and CRITICAL_CLIPPED (wave-4 fix round)', () => {
  const drop = (set) => hourlyCsv({ mutate: (row, h) => (set.has(h) ? 'DROP' : null) });
  it('REG D2 a single missing hour is a hard failure with a row number by default', () => {
    const r = strictParse(drop(new Set([500])));
    expect(r.ok).toBe(false);
    expect(r.errors[0].code).toBe('CSV_ROW_COUNT');
    expect(r.errors[0].row).toBeGreaterThan(0);
  });
  it('REG D2 leniency is opt-in and still warns', () => {
    const r = strictParse(drop(new Set([500])), { max_gap_fraction: LENIENT_MAX_GAP_FRACTION });
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toContain('CSV_GAPS_FILLED');
  });
  it('REG D2 CRITICAL_CLIPPED warning when critical exceeds site', () => {
    const r = strictParse(hourlyCsv({ mutate: (row, h) => (h === 100 || h === 101 ? [row[0], 10, 99] : null) }));
    expect(r.ok).toBe(true);
    const w = r.warnings.find((x) => x.code === 'CRITICAL_CLIPPED');
    expect(w).toMatchObject({ severity: 'warn', module: 'ingest' });
    expect(w.message).toMatch(/2 hour/);
  });
  it('REG D2 no CRITICAL_CLIPPED when critical is a subset', () => {
    expect(strictParse(hourlyCsv()).warnings.map((x) => x.code)).not.toContain('CRITICAL_CLIPPED');
  });
});
