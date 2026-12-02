// Tests for netlify/functions/pvwatts.mjs (REQ-ENG-03). Owner: pv-resource-modeler.
// Mocked fetch only: no network, no real key. The fake key below is a test constant.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { handle, config, parsePvwattsResponse, validateRequest } from '../netlify/functions/pvwatts.mjs';

const KEY = 'TESTKEY-pvwatts-0123456789abcdef-DO-NOT-LEAK';
const VALID = { lat_deg: 27.95, lon_deg: -82.46, tilt_deg: 20, azimuth_deg: 180, losses_fraction: 0.14, array_type: 1, module_type: 0, dc_ac_ratio: 1.2, inverter_eff: 0.96 };

/** Hourly W series with a daylight bump, scaled so the annual total equals `annual_kwh` (kWh for the system). */
function acSeries(annual_kwh) {
  const raw = new Array(8760);
  let s = 0;
  for (let h = 0; h < 8760; h++) {
    const hod = h % 24;
    raw[h] = hod >= 6 && hod < 18 ? Math.sin((Math.PI * (hod - 6 + 0.5)) / 12) : 0;
    s += raw[h];
  }
  return raw.map((v) => (v * annual_kwh * 1000) / s); // W (= Wh in an hour)
}

/** PVWatts V8 hourly response shape (outputs.ac/dc in W, station_info.tz). */
function upstream({ capacity_kw = 1, annual_kwh, tz = -5, withDc = true, extra = {} } = {}) {
  const ac = acSeries(annual_kwh);
  return {
    inputs: { system_capacity: String(capacity_kw), timeframe: 'hourly' },
    errors: [], warnings: [], version: '8.3.0',
    station_info: { lat: 27.9, lon: -82.5, tz, city: 'TAMPA' },
    outputs: {
      ac, ...(withDc ? { dc: ac.map((v) => v / 0.96) } : {}),
      ac_annual: annual_kwh, capacity_factor: annual_kwh / (capacity_kw * 8760) * 100, ...extra,
    },
  };
}

function post(body, { headers = {}, raw } = {}) {
  return new Request('https://example.test/api/pvwatts', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw ?? JSON.stringify(body),
  });
}
const okFetch = (payload, status = 200) => vi.fn(async () => new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } }));
const ENV = { NREL_API_KEY: KEY };

describe('golden: PVWatts V8 response parse (docs/02 s2.2 worked example)', () => {
  // Docs example: 4 kW, Boulder (40, -105), roof-fixed, tilt 10, 14 % losses -> ac_annual ~ 4,131 kWh, CF ~ 11.8 %.
  // The monthly values are not in docs/02, so the hourly series is a synthetic fixture normalised to the documented annual total.
  const body = upstream({ capacity_kw: 4, annual_kwh: 4131, tz: -7 });

  it('normalises W for a 4 kW system to kWh per kWdc and matches the documented annual and capacity factor', () => {
    const r = parsePvwattsResponse(body, { system_capacity_kw: 4, losses_fraction: 0.14, inverter_eff: 0.96, tilt_deg: 10, azimuth_deg: 180 });
    expect(r.ok).toBe(true);
    const ac = r.profile.ac_kwh_per_kwdc;
    expect(ac).toHaveLength(8760);
    const annualPerKw = ac.reduce((a, b) => a + b, 0);
    expect(annualPerKw).toBeCloseTo(4131 / 4, 6);
    expect(annualPerKw * 4 / (4 * 8760)).toBeCloseTo(0.118, 3); // capacity factor ~11.8 %
    expect(r.profile).toMatchObject({ id: 'pvwatts-v8', label: 'PVWatts V8', source: 'S11', utc_offset_h: -7, time_basis: 'LST hour-beginning', tilt_deg: 10, system_loss_applied: 0.14 });
    expect(r.profile.dc_kwh_per_kwdc).toHaveLength(8760);
    expect(r.profile.dc_kwh_per_kwdc[12]).toBeCloseTo(r.profile.ac_kwh_per_kwdc[12] / 0.96, 12);
  });

  it('derives DC from AC when the upstream omits dc', () => {
    const r = parsePvwattsResponse(upstream({ annual_kwh: 1000, withDc: false }), { system_capacity_kw: 1, losses_fraction: 0.14, inverter_eff: 0.96, tilt_deg: 20, azimuth_deg: 180 });
    expect(r.ok).toBe(true);
    expect(r.profile.dc_kwh_per_kwdc[12]).toBeCloseTo(r.profile.ac_kwh_per_kwdc[12] / 0.96, 12);
  });

  it('rejects wrong length, negative values, missing/non-integer tz, and upstream errors', () => {
    const ctx = { system_capacity_kw: 1, losses_fraction: 0.14, inverter_eff: 0.96 };
    const b1 = upstream({ annual_kwh: 1000 }); b1.outputs.ac = b1.outputs.ac.slice(0, 8000);
    expect(parsePvwattsResponse(b1, ctx).ok).toBe(false);
    const b2 = upstream({ annual_kwh: 1000 }); b2.outputs.ac[10] = -1;
    expect(parsePvwattsResponse(b2, ctx).ok).toBe(false);
    expect(parsePvwattsResponse(upstream({ annual_kwh: 1000, tz: -5.5 }), ctx).ok).toBe(false);
    const b3 = upstream({ annual_kwh: 1000 }); delete b3.station_info.tz;
    expect(parsePvwattsResponse(b3, ctx).ok).toBe(false);
    const b4 = upstream({ annual_kwh: 1000 }); b4.errors = ['bad'];
    expect(parsePvwattsResponse(b4, ctx).ok).toBe(false);
    expect(parsePvwattsResponse(null, ctx).ok).toBe(false);
  });
});

describe('handle(): success path with mocked fetch', () => {
  it('returns { ok:true, profile } labelled PVWatts V8, 8,760 values, plausible yield', async () => {
    const f = okFetch(upstream({ annual_kwh: 1450 }));
    const res = await handle(post(VALID), { env: ENV, fetchImpl: f });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const j = await res.json();
    expect(j.ok).toBe(true);
    expect(j.profile.label).toBe('PVWatts V8');
    expect(j.profile.id).toBe('pvwatts-v8');
    expect(j.profile.source).toBe('S11');
    expect(j.profile.dc_kwh_per_kwdc).toHaveLength(8760);
    expect(j.profile.ac_kwh_per_kwdc.reduce((a, b) => a + b, 0)).toBeCloseTo(1450, 6);
    expect(j.profile.utc_offset_h).toBe(-5);
  });

  it('calls PVWatts V8 hourly with system_capacity=1, percent losses, the key in a header only', async () => {
    const f = okFetch(upstream({ annual_kwh: 1450 }));
    await handle(post(VALID), { env: ENV, fetchImpl: f });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://developer.nlr.gov/api/pvwatts/v8.json');
    expect(u.searchParams.get('timeframe')).toBe('hourly');
    expect(u.searchParams.get('system_capacity')).toBe('1');
    expect(u.searchParams.get('losses')).toBe('14');
    expect(u.searchParams.get('inv_eff')).toBe('96');
    expect(u.searchParams.get('lat')).toBe('27.95');
    expect(u.searchParams.get('lon')).toBe('-82.46');
    expect(u.searchParams.get('tilt')).toBe('20');
    expect(u.searchParams.get('azimuth')).toBe('180');
    expect(url).not.toContain(KEY);
    expect(url).not.toMatch(/api_key/);
    expect(init.headers['X-Api-Key']).toBe(KEY);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('defaults optional fields', async () => {
    const f = okFetch(upstream({ annual_kwh: 1450 }));
    const res = await handle(post({ lat_deg: 40, lon_deg: -105 }), { env: ENV, fetchImpl: f });
    expect(res.status).toBe(200);
    const u = new URL(f.mock.calls[0][0]);
    expect(u.searchParams.get('tilt')).toBe('20');
    expect(u.searchParams.get('array_type')).toBe('1');
    expect(u.searchParams.get('dc_ac_ratio')).toBe('1.2');
  });
});

describe('missing key (REQ-ENG-03 AC3): clean error, no outbound fetch', () => {
  for (const [name, env] of [['undefined', {}], ['empty string', { NREL_API_KEY: '' }]]) {
    it('503 NOT_CONFIGURED when NREL_API_KEY is ' + name, async () => {
      const f = vi.fn();
      const res = await handle(post(VALID), { env, fetchImpl: f });
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe('NOT_CONFIGURED');
      expect(f).not.toHaveBeenCalled();
    });
  }
});

describe('the key never appears in any response', () => {
  it('across success and every error path (including an upstream that echoes the key)', async () => {
    const echo = { errors: ['invalid api_key ' + KEY], message: KEY, outputs: null };
    const hang = vi.fn((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted ' + KEY), { name: 'AbortError' })))));
    const cases = [
      handle(post(VALID), { env: ENV, fetchImpl: okFetch(upstream({ annual_kwh: 1450 })) }),
      handle(post(VALID), { env: ENV, fetchImpl: okFetch(echo) }),
      handle(post(VALID), { env: ENV, fetchImpl: okFetch(echo, 403) }),
      handle(post(VALID), { env: ENV, fetchImpl: okFetch(echo, 429) }),
      handle(post(VALID), { env: ENV, fetchImpl: okFetch(echo, 500) }),
      handle(post(VALID), { env: ENV, fetchImpl: vi.fn(async () => { throw new Error('connect failed ' + KEY); }) }),
      handle(post(VALID), { env: ENV, fetchImpl: hang, timeoutMs: 5 }),
      handle(post({ ...VALID, lat_deg: 'x' }), { env: ENV, fetchImpl: vi.fn() }),
      handle(post(null, { raw: '{bad' }), { env: ENV, fetchImpl: vi.fn() }),
      handle(new Request('https://example.test/api/pvwatts', { method: 'GET' }), { env: ENV, fetchImpl: vi.fn() }),
      handle(post(VALID), { env: {}, fetchImpl: vi.fn() }),
    ];
    for (const res of await Promise.all(cases)) {
      const text = await res.text();
      expect(text).not.toContain(KEY);
      expect(text).not.toContain('TESTKEY');
      for (const [k, v] of res.headers) expect(k + v).not.toContain('TESTKEY');
    }
  });

  it('the function source reads NREL_API_KEY only inside handle() and never logs', () => {
    const src = readFileSync(new URL('../netlify/functions/pvwatts.mjs', import.meta.url), 'utf8');
    expect(src.match(/NREL_API_KEY/g).length).toBeGreaterThan(0);
    const beforeHandle = src.slice(0, src.indexOf('export async function handle'));
    expect(beforeHandle).not.toMatch(/process\.env/);
    expect(beforeHandle).not.toMatch(/env\.NREL_API_KEY/);
    expect(src).not.toMatch(/console\./);
  });
});

describe('failures map to clean errors so the client can fall back (PV_LIVE_FALLBACK)', () => {
  it('upstream 429 -> 429 RATE_LIMITED', async () => {
    const res = await handle(post(VALID), { env: ENV, fetchImpl: okFetch({}, 429) });
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe('RATE_LIMITED');
  });
  it('upstream 500/403 -> 502 UPSTREAM_ERROR', async () => {
    for (const s of [500, 403]) {
      const res = await handle(post(VALID), { env: ENV, fetchImpl: okFetch({}, s) });
      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe('UPSTREAM_ERROR');
    }
  });
  it('network failure -> 502 UPSTREAM_ERROR', async () => {
    const res = await handle(post(VALID), { env: ENV, fetchImpl: vi.fn(async () => { throw new TypeError('x'); }) });
    expect(res.status).toBe(502);
  });
  it('timeout aborts the upstream call -> 504 UPSTREAM_TIMEOUT', async () => {
    const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))));
    const res = await handle(post(VALID), { env: ENV, fetchImpl: hang, timeoutMs: 10 });
    expect(res.status).toBe(504);
    expect((await res.json()).error.code).toBe('UPSTREAM_TIMEOUT');
  });
  it('wrong series length or upstream errors -> 502', async () => {
    const short = upstream({ annual_kwh: 1000 }); short.outputs.ac = short.outputs.ac.slice(0, 100);
    let res = await handle(post(VALID), { env: ENV, fetchImpl: okFetch(short) });
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe('BAD_UPSTREAM_SHAPE');
    res = await handle(post(VALID), { env: ENV, fetchImpl: okFetch({ errors: ['x'], outputs: {} }) });
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe('UPSTREAM_ERROR');
  });
  it('unparseable upstream body -> 502 BAD_UPSTREAM_SHAPE', async () => {
    const f = vi.fn(async () => new Response('<html>', { status: 200 }));
    const res = await handle(post(VALID), { env: ENV, fetchImpl: f });
    expect(res.status).toBe(502);
    expect((await res.json()).error.code).toBe('BAD_UPSTREAM_SHAPE');
  });
});

describe('request validation and bounds', () => {
  const run = async (req, env = ENV) => { const f = vi.fn(); const res = await handle(req, { env, fetchImpl: f }); return { res, f }; };

  it('405 for non-POST with Allow header', async () => {
    const { res, f } = await run(new Request('https://x.test/api/pvwatts', { method: 'GET' }));
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
    expect(f).not.toHaveBeenCalled();
  });
  it('415 for non-JSON content type', async () => {
    const { res } = await run(new Request('https://x.test/api/pvwatts', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' }));
    expect(res.status).toBe(415);
  });
  it('413 for body over 2048 bytes', async () => {
    const { res, f } = await run(post({ ...VALID, pad: 'x'.repeat(2100) }));
    expect(res.status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });
  it('400 BAD_JSON', async () => {
    const { res } = await run(post(null, { raw: '{not json' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('BAD_JSON');
  });
  it('400 INVALID_INPUT for out-of-range / wrong-type / missing fields, naming the field and bound, no fetch', async () => {
    const bad = [
      [{ ...VALID, lat_deg: 91 }, 'lat_deg'], [{ ...VALID, lon_deg: -181 }, 'lon_deg'], [{ ...VALID, tilt_deg: 120 }, 'tilt_deg'],
      [{ ...VALID, azimuth_deg: 361 }, 'azimuth_deg'], [{ ...VALID, losses_fraction: 14 }, 'losses_fraction'],
      [{ ...VALID, array_type: 1.5 }, 'array_type'], [{ ...VALID, dc_ac_ratio: 0 }, 'dc_ac_ratio'], [{ ...VALID, inverter_eff: 1.2 }, 'inverter_eff'],
      [{ ...VALID, lat_deg: '27.95' }, 'lat_deg'], [{ ...VALID, lon_deg: null, lat_deg: 10 }, 'lon_deg'], [{ ...VALID, lat_deg: NaN }, 'lat_deg'],
      [{ lon_deg: 1 }, 'lat_deg'],
    ];
    for (const [body, field] of bad) {
      const { res, f } = await run(post(body, { raw: JSON.stringify(body) }));
      expect(res.status).toBe(400);
      const j = await res.json();
      expect(j.error.code).toBe('INVALID_INPUT');
      expect(j.error.message).toContain(field);
      expect(f).not.toHaveBeenCalled();
    }
    expect((await run(post([1, 2]))).res.status).toBe(400);
  });
  it('validateRequest accepts the boundaries', () => {
    expect(validateRequest({ lat_deg: -90, lon_deg: 180, tilt_deg: 0, azimuth_deg: 360, losses_fraction: 0.5 }).ok).toBe(true);
  });
  it('ACCESS_CODE gate: 401 without the code, ok with it', async () => {
    const env = { ...ENV, ACCESS_CODE: 'sesame' };
    expect((await run(post(VALID), env)).res.status).toBe(401);
    const f = okFetch(upstream({ annual_kwh: 1450 }));
    const res = await handle(post(VALID, { headers: { 'X-Access-Code': 'sesame' } }), { env, fetchImpl: f });
    expect(res.status).toBe(200);
  });
});

describe('config', () => {
  it('path is /api/pvwatts with a rate limit', () => {
    expect(config.path).toBe('/api/pvwatts');
    expect(config.rateLimit).toMatchObject({ windowLimit: 10, windowSize: 60 });
  });
});

describe('wave-4 fix round regressions (Kai)', () => {
  const run = (payload, extra = {}) => handle(post(VALID), { env: ENV, fetchImpl: okFetch(payload), ...extra });
  const shape = async (res) => { expect(res.status).toBe(502); expect((await res.json()).error.code).toBe('BAD_UPSTREAM_SHAPE'); };

  it('REG Zed-F3 hourly value above 1.3 kWh/kWdc is rejected', async () => {
    const u = upstream({ annual_kwh: 1500 }); u.outputs.ac[12] = 1.5e3; u.outputs.dc[12] = 1.6e3;
    await shape(await run(u));
  });
  it('REG Zed-F3 annual above 3,000 kWh/kWdc is rejected', async () => {
    const u = upstream({ annual_kwh: 3200 }); // hourly peak stays < 1.3 with the sine shape
    expect(Math.max(...u.outputs.ac) / 1000).toBeLessThan(1.3);
    await shape(await run(u));
  });
  it('REG Zed-F3 night-time production (mid-latitude) is rejected; polar latitudes skip the check', async () => {
    const u = upstream({ annual_kwh: 1500 }); u.outputs.ac[24 * 100 + 1] = 400; u.outputs.dc[24 * 100 + 1] = 420;
    await shape(await run(u));
    const r = parsePvwattsResponse(u, { system_capacity_kw: 1, losses_fraction: 0.14, inverter_eff: 0.96, lat_deg: 27.9 });
    expect(r.ok).toBe(false);
    u.station_info.lat = 70;
    expect(parsePvwattsResponse(u, { system_capacity_kw: 1, losses_fraction: 0.14, inverter_eff: 0.96 }).ok).toBe(true);
  });
  it('REG Zed-F3 NaN/Infinity-like and string values are rejected; a normal profile still passes', async () => {
    const u = upstream({ annual_kwh: 1500 }); u.outputs.ac[5] = '3';
    await shape(await run(u));
    expect((await run(upstream({ annual_kwh: 1500 }))).status).toBe(200);
  });

  it('REG Viktor-F-2 access code is compared in constant time (safeEqual) and still gates correctly', async () => {
    const env = { ...ENV, ACCESS_CODE: 'sesame-123' };
    const f = vi.fn();
    for (const h of [{}, { 'x-access-code': 'sesame-12' }, { 'x-access-code': 'sesame-1234' }]) {
      const res = await handle(post(VALID, { headers: h }), { env, fetchImpl: f });
      expect(res.status).toBe(401);
    }
    expect(f).not.toHaveBeenCalled();
    const ok = await handle(post(VALID, { headers: { 'x-access-code': 'sesame-123' } }), { env, fetchImpl: okFetch(upstream({ annual_kwh: 1500 })) });
    expect(ok.status).toBe(200);
    const src = readFileSync(new URL('../netlify/functions/pvwatts.mjs', import.meta.url), 'utf8');
    expect(src).toMatch(/timingSafeEqual/);
    expect(src).not.toMatch(/x-access-code'\) !== accessCode/);
  });

  it('REG Viktor-F-3 oversized request body without content-length is cut off at 2048 bytes (streamed)', async () => {
    const big = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"a":"' + 'x'.repeat(3000) + '"}')); c.close(); } });
    const req = new Request('https://example.test/api/pvwatts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: big, duplex: 'half' });
    const f = vi.fn();
    const res = await handle(req, { env: ENV, fetchImpl: f });
    expect(res.status).toBe(413);
    expect(f).not.toHaveBeenCalled();
  });
  it('REG Zed-F5 oversized upstream body is capped before parsing', async () => {
    let pulled = 0;
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    const stream = new ReadableStream({ pull(c) { pulled++; c.enqueue(chunk); if (pulled > 50) c.close(); } });
    const f = vi.fn(async () => new Response(stream, { status: 200 }));
    const res = await handle(post(VALID), { env: ENV, fetchImpl: f });
    await shape(res);
    expect(pulled).toBeLessThan(10); // stopped reading early
    const cl = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-length': '99999999' } }));
    await shape(await handle(post(VALID), { env: ENV, fetchImpl: cl }));
  });

  it('REG Viktor-F-5 upstream 502 message carries no upstream status', async () => {
    const res = await handle(post(VALID), { env: ENV, fetchImpl: okFetch({}, 503) });
    const b = await res.json();
    expect(res.status).toBe(502);
    expect(b.error.message).not.toMatch(/\d{3}|HTTP/);
  });

  it('REG Viktor-F-4 every response carries X-Content-Type-Options: nosniff', async () => {
    const cases = [
      handle(new Request('https://example.test/api/pvwatts', { method: 'GET' }), { env: ENV, fetchImpl: vi.fn() }),
      handle(post({}), { env: ENV, fetchImpl: vi.fn() }),
      handle(post(VALID), { env: {}, fetchImpl: vi.fn() }),
      run(upstream({ annual_kwh: 1500 })),
      handle(post(VALID), { env: ENV, fetchImpl: okFetch({}, 500) }),
    ];
    for (const r of await Promise.all(cases)) expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
