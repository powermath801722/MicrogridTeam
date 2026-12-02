import { describe, it, expect } from 'vitest';
import { handleMessage } from './worker.js';
import { createEngineClient } from './worker-client.js';
import { loadSampleSite } from '../data/sample-site/index.js';
import { buildCalendar } from './time.js';

const pad = (n) => String(n).padStart(2, '0');

describe('worker protocol (handleMessage)', () => {
  it('parse_csv returns number[] series; unknown type returns an error message', () => {
    const rows = ['timestamp_lst,site_kw'];
    const c = buildCalendar({ year: 2025 });
    for (let h = 0; h < 8760; h++) rows.push(`2025-${pad(c.month[h])}-${pad(c.day_of_month[h])} ${pad(c.hour_of_day[h])}:00,10`);
    const out = [];
    handleMessage({ type: 'parse_csv', id: 'a', text: rows.join('\n') }, (m) => out.push(m));
    expect(out[0].type).toBe('csv');
    expect(out[0].id).toBe('a');
    expect(out[0].parsed.ok).toBe(true);
    expect(Array.isArray(out[0].parsed.site_kw)).toBe(true);
    const e = [];
    handleMessage({ type: 'nope', id: 'b' }, (m) => e.push(m));
    expect(e[0]).toMatchObject({ type: 'error', id: 'b', error: { code: 'UNKNOWN_TYPE' } });
  });
});

describe('createEngineClient inline fallback', () => {
  it('runs analyze in inline mode when Worker is undefined', async () => {
    const c = createEngineClient({ forceInline: true });
    expect(c.mode).toBe('inline');
    const { site, design, assumptions } = loadSampleSite('bayview-clinic');
    const r = await c.analyze(site, design, assumptions, { include_hourly: false });
    expect(r.ok).toBe(true);
    expect(r.hourly).toBe(null);
    c.terminate();
  });
});

describe('REG D2 worker parse_csv uses ingest/parseIntervalCsv in strict mode', () => {
  const c = buildCalendar({ year: 2025 });
  const hourly = (fn, header = 'timestamp_lst,site_kw') => {
    const rows = [header];
    for (let h = 0; h < 8760; h++) {
      const r = fn(h);
      if (r !== null) rows.push(`2025-${pad(c.month[h])}-${pad(c.day_of_month[h])} ${pad(c.hour_of_day[h])}:00,${r}`);
    }
    return rows.join('\n');
  };
  const parse = (text) => { const out = []; handleMessage({ type: 'parse_csv', id: 'x', text }, (m) => out.push(m)); return out[0]; };

  it('REG D2 15-minute kWh data are accepted and averaged to hourly kW', () => {
    const rows = ['timestamp,site_kwh'];
    for (let h = 0; h < 8760; h++) {
      for (const mi of ['00', '15', '30', '45']) rows.push(`2025-${pad(c.month[h])}-${pad(c.day_of_month[h])} ${pad(c.hour_of_day[h])}:${mi},2.5`);
    }
    const m = parse(rows.join('\n'));
    expect(m.type).toBe('csv');
    expect(m.parsed.ok).toBe(true);
    expect(m.parsed.site_kw.length).toBe(8760);
    expect(m.parsed.site_kw[100]).toBeCloseTo(10, 12);
    expect(m.parsed.year).toBe(2025);
  });
  it('REG D2 strict gaps: a single missing hour is a hard failure with a row/line', () => {
    const m = parse(hourly((h) => (h === 4000 ? null : 10)));
    expect(m.parsed.ok).toBe(false);
    const e = m.parsed.errors[0];
    expect(typeof e.code).toBe('string');
    expect(typeof e.message).toBe('string');
    expect(Number.isInteger(e.line)).toBe(true);
  });
  it('REG D2 formula-looking cells are rejected and never echoed raw', () => {
    const m = parse(hourly((h) => (h === 5 ? '=HYPERLINK("http://x")' : 10)));
    expect(m.parsed.ok).toBe(false);
    expect(JSON.stringify(m.parsed.errors)).not.toMatch(/"=HYPERLINK/);
  });
  it('REG D2 critical above site carries CRITICAL_CLIPPED; series are plain number[]', () => {
    const m = parse(hourly((h) => (h === 10 ? '10,20' : '10,5'), 'timestamp_lst,site_kw,critical_kw'));
    expect(m.parsed.ok).toBe(true);
    expect(Array.isArray(m.parsed.site_kw)).toBe(true);
    expect(Array.isArray(m.parsed.critical_kw)).toBe(true);
    expect(m.parsed.warnings.map((w) => w.code)).toContain('CRITICAL_CLIPPED');
  });
});
