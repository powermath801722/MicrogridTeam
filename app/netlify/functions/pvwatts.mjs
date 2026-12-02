// POST /api/pvwatts: opt-in proxy to NREL/NLR PVWatts V8 [S11 H] (REQ-ENG-03, ADR 0002 §9, ADR 0003).
// Owner: pv-resource-modeler. Server only: never imported from src/.
//
// Security contract (ADR 0003 §2):
//  - NREL_API_KEY (and ACCESS_CODE) are read ONLY inside handle(), from the injected `env`; never at module top level.
//  - The key is sent in the X-Api-Key request header (not the URL) and is never logged or echoed. Upstream bodies,
//    stack traces and env values are never forwarded to the client.
//  - Missing key => 503 NOT_CONFIGURED with NO outbound fetch, so the client falls back (warning PV_LIVE_FALLBACK).
//  - POST only, JSON only, body <= 2048 bytes, every numeric input bounded, upstream timeout 10 s.

import { createHash, timingSafeEqual } from 'node:crypto';

const UPSTREAM_URL = 'https://developer.nlr.gov/api/pvwatts/v8.json';
const MAX_BODY_BYTES = 2048;
const DEFAULT_TIMEOUT_MS = 10000;
const HOURS = 8760;
const MAX_UPSTREAM_BYTES = 4 * 1024 * 1024; // a real hourly V8 response is ~0.5 MB; cap before parsing (Zed F5)

// Physical plausibility bounds on upstream hourly values, kWh per kWdc per hour. Not from docs/02 directly:
// docs/02 s2.3 [S11/M] gives 700-2,200 kWh/kWdc/yr as the *warn* band; the hard-reject limits below are
// project assumptions, source "user", status V (verify with a PV engineer). 1.3 = 1 kW STC x ~1.3 for
// cloud-edge irradiance enhancement; 3,000 = well above the best-case 1,900 + margin; night 0.02 = numerical noise.
export const PV_BOUNDS = Object.freeze({
  max_hourly_kwh_per_kwdc: { value: 1.3, unit: 'kWh/kWdc/h', source: 'user', status: 'V' },
  max_annual_kwh_per_kwdc: { value: 3000, unit: 'kWh/kWdc/yr', source: 'user', status: 'V' },
  max_night_kwh_per_kwdc: { value: 0.02, unit: 'kWh/kWdc/h', source: 'user', status: 'V' },
  night_hours_lst: { value: [0, 1, 2, 23], unit: 'hour of day (LST, hour-beginning)', source: 'user', status: 'V' },
  night_check_max_abs_lat_deg: { value: 60, unit: 'deg', source: 'user', status: 'V' },
});

export const config = {
  path: '/api/pvwatts',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};

// field: [min, max, default, integerOnly]; required fields have default === undefined.
const FIELDS = {
  lat_deg: [-90, 90, undefined, false],
  lon_deg: [-180, 180, undefined, false],
  tilt_deg: [0, 90, 20, false],
  azimuth_deg: [0, 360, 180, false],
  losses_fraction: [0, 0.5, 0.14, false],
  array_type: [0, 4, 1, true],
  module_type: [0, 2, 0, true],
  dc_ac_ratio: [0.5, 2.0, 1.2, false],
  inverter_eff: [0.9, 0.99, 0.96, false],
};

/** fraction -> percent string without float noise (0.14 -> '14'). */
function pct(f) {
  return String(Math.round(f * 1e6) / 1e4);
}

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(extraHeaders || {}) },
  });
}

function fail(status, code, message, extraHeaders) {
  return json(status, { error: { code, message } }, extraHeaders);
}

/** Constant-time compare via fixed-length digests (same as ask.mjs). */
function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

/** Read a Request/Response body as text, streaming, aborting once `max` bytes are exceeded. Returns null if over cap. */
async function readCapped(msg, max) {
  const cl = Number(msg.headers.get('content-length'));
  if (Number.isFinite(cl) && cl > max) return null;
  if (!msg.body) return '';
  const reader = msg.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* ignore */ } return null; }
    parts.push(Buffer.from(value));
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

/** Validate and bound the request body. Returns { ok:true, value } or { ok:false, message }. */
export function validateRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, message: 'Request body must be a JSON object.' };
  const value = {};
  for (const [name, [min, max, def, intOnly]] of Object.entries(FIELDS)) {
    let v = body[name];
    if (v === undefined || v === null) {
      if (def === undefined) return { ok: false, message: name + ' is required (number between ' + min + ' and ' + max + ').' };
      v = def;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, message: name + ' must be a finite number between ' + min + ' and ' + max + '.' };
    if (v < min || v > max) return { ok: false, message: name + ' must be between ' + min + ' and ' + max + '.' };
    if (intOnly && !Number.isInteger(v)) return { ok: false, message: name + ' must be an integer between ' + min + ' and ' + max + '.' };
    value[name] = v;
  }
  return { ok: true, value };
}

/**
 * Convert a PVWatts V8 hourly response into a PvProfile (ADR 0002 §3.1). Pure; exported for tests.
 * `outputs.ac` / `outputs.dc` are hourly W for the requested system_capacity (kW DC); W / 1000 / capacity = kWh per kWdc per hour.
 * @returns {{ok:true, profile:object}|{ok:false, message:string}}
 */
export function parsePvwattsResponse(data, { system_capacity_kw = 1, losses_fraction, inverter_eff, tilt_deg, azimuth_deg, lat_deg: req_lat = null } = {}) {
  if (!data || typeof data !== 'object') return { ok: false, message: 'Upstream response was not an object.' };
  if (Array.isArray(data.errors) && data.errors.length > 0) return { ok: false, message: 'Upstream reported an error.', upstream: true };
  const out = data.outputs;
  if (!out || !Array.isArray(out.ac) || out.ac.length !== HOURS) return { ok: false, message: 'Upstream hourly AC series did not have 8,760 values.' };
  const hasDc = Array.isArray(out.dc) && out.dc.length === HOURS;
  const conv = 1 / (1000 * system_capacity_kw);
  const ac = new Array(HOURS);
  const dc = new Array(HOURS);
  for (let h = 0; h < HOURS; h++) {
    const a = out.ac[h];
    if (typeof a !== 'number' || !Number.isFinite(a) || a < 0) return { ok: false, message: 'Upstream AC series held a non-numeric or negative value.' };
    ac[h] = a * conv;
    if (ac[h] > PV_BOUNDS.max_hourly_kwh_per_kwdc.value) return { ok: false, message: 'Upstream AC value exceeded the physical hourly bound.' };
    if (hasDc) {
      const d = out.dc[h];
      if (typeof d !== 'number' || !Number.isFinite(d) || d < 0) return { ok: false, message: 'Upstream DC series held a non-numeric or negative value.' };
      dc[h] = d * conv;
      if (dc[h] > PV_BOUNDS.max_hourly_kwh_per_kwdc.value) return { ok: false, message: 'Upstream DC value exceeded the physical hourly bound.' };
    } else {
      dc[h] = ac[h] / inverter_eff; // fallback: clipped energy is not recoverable without the DC series
    }
  }
  let annual = 0;
  for (let h = 0; h < HOURS; h++) annual += ac[h];
  if (annual > PV_BOUNDS.max_annual_kwh_per_kwdc.value) return { ok: false, message: 'Upstream annual yield exceeded the physical bound.' };
  const st = data.station_info || {};
  const tz = st.tz;
  if (typeof tz !== 'number' || !Number.isInteger(tz) || tz < -12 || tz > 14) {
    return { ok: false, message: 'Upstream time zone offset was missing or not a whole-hour offset.' };
  }
  const lat = typeof st.lat === 'number' ? st.lat : null;
  const lon = typeof st.lon === 'number' ? st.lon : null;
  const checkLat = lat !== null ? lat : req_lat;
  if (checkLat !== null && Math.abs(checkLat) <= PV_BOUNDS.night_check_max_abs_lat_deg.value) {
    const nightMax = PV_BOUNDS.max_night_kwh_per_kwdc.value;
    for (let h = 0; h < HOURS; h++) {
      if (PV_BOUNDS.night_hours_lst.value.includes(h % 24) && (ac[h] > nightMax || dc[h] > nightMax)) {
        return { ok: false, message: 'Upstream series produced energy at night.' };
      }
    }
  }
  return {
    ok: true,
    profile: {
      id: 'pvwatts-v8',
      label: 'PVWatts V8',
      source: 'S11',
      data_tier: 'pvwatts-v8-live',
      origin: 'NREL/NLR PVWatts V8 hourly output (NSRDB TMY weather), fetched live on user consent.',
      lat_deg: lat, lon_deg: lon, utc_offset_h: tz, time_basis: 'LST hour-beginning',
      tilt_deg, azimuth_deg, system_loss_applied: losses_fraction, inverter_eff,
      dc_kwh_per_kwdc: dc,
      ac_kwh_per_kwdc: ac,
    },
  };
}

/**
 * Testable handler. Tests inject `env` and `fetchImpl` (zero spend, no network).
 * @param {Request} req
 * @param {{env: Record<string,string|undefined>, fetchImpl: typeof fetch, timeoutMs?: number}} ctx
 */
export async function handle(req, { env, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  if (req.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.', { Allow: 'POST' });

  const ctype = req.headers.get('content-type') || '';
  if (!/^application\/json\b/i.test(ctype)) return fail(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');

  // Optional shared-secret gate, same as /api/ask.
  const accessCode = env && env.ACCESS_CODE;
  if (accessCode) {
    const given = req.headers.get('x-access-code');
    if (!given || !safeEqual(given, accessCode)) return fail(401, 'UNAUTHORIZED', 'Access code missing or incorrect.');
  }

  let text;
  try { text = await readCapped(req, MAX_BODY_BYTES); } catch { return fail(400, 'BAD_JSON', 'Request body could not be read.'); }
  if (text === null) return fail(413, 'BODY_TOO_LARGE', 'Request body must be at most ' + MAX_BODY_BYTES + ' bytes.');
  let body;
  try { body = JSON.parse(text); } catch { return fail(400, 'BAD_JSON', 'Request body is not valid JSON.'); }

  const v = validateRequest(body);
  if (!v.ok) return fail(400, 'INVALID_INPUT', v.message);
  const p = v.value;

  const key = env && env.NREL_API_KEY;
  if (!key || typeof key !== 'string') return fail(503, 'NOT_CONFIGURED', 'Live PV data is not configured on this deployment; the bundled fallback profile will be used.');

  const params = new URLSearchParams({
    system_capacity: '1',
    module_type: String(p.module_type),
    array_type: String(p.array_type),
    losses: pct(p.losses_fraction),
    tilt: String(p.tilt_deg),
    azimuth: String(p.azimuth_deg),
    lat: String(p.lat_deg),
    lon: String(p.lon_deg),
    dc_ac_ratio: String(p.dc_ac_ratio),
    inv_eff: pct(p.inverter_eff),
    timeframe: 'hourly',
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(UPSTREAM_URL + '?' + params.toString(), {
      method: 'GET',
      headers: { 'X-Api-Key': key, Accept: 'application/json' },
      signal: ctrl.signal,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') return fail(504, 'UPSTREAM_TIMEOUT', 'The PV data service did not respond in time.');
    return fail(502, 'UPSTREAM_ERROR', 'The PV data service could not be reached.');
  }

  let data = null;
  try {
    if (res.status === 429) { clearTimeout(timer); return fail(429, 'RATE_LIMITED', 'The PV data service is rate limiting requests; try again later.'); }
    if (!res.ok) { clearTimeout(timer); return fail(502, 'UPSTREAM_ERROR', 'The PV data service returned an error.'); }
    const raw = await readCapped(res, MAX_UPSTREAM_BYTES);
    if (raw === null) { clearTimeout(timer); return fail(502, 'BAD_UPSTREAM_SHAPE', 'The PV data service returned an unreadable response.'); }
    data = JSON.parse(raw);
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') return fail(504, 'UPSTREAM_TIMEOUT', 'The PV data service did not respond in time.');
    return fail(502, 'BAD_UPSTREAM_SHAPE', 'The PV data service returned an unreadable response.');
  }
  clearTimeout(timer);

  const parsed = parsePvwattsResponse(data, {
    system_capacity_kw: 1, losses_fraction: p.losses_fraction, inverter_eff: p.inverter_eff, tilt_deg: p.tilt_deg, azimuth_deg: p.azimuth_deg, lat_deg: p.lat_deg,
  });
  if (!parsed.ok) return fail(502, parsed.upstream ? 'UPSTREAM_ERROR' : 'BAD_UPSTREAM_SHAPE', parsed.message);
  // Site coordinates are the user's own request values when upstream omitted them.
  if (parsed.profile.lat_deg === null) parsed.profile.lat_deg = p.lat_deg;
  if (parsed.profile.lon_deg === null) parsed.profile.lon_deg = p.lon_deg;
  return json(200, { ok: true, profile: parsed.profile });
}

export default async (req) => handle(req, { env: process.env, fetchImpl: fetch });
