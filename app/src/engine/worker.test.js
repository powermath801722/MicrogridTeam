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
