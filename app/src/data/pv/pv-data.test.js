// Tests for src/data/pv/ (bundled profiles, resolver, live client). Owner: pv-resource-modeler.
import { describe, it, expect, vi } from 'vitest';
import { PV_PROFILES, getPvProfile, resolvePvProfile, SAMPLE_SITE_PV_PROFILE } from './index.js';
import { fetchLiveProfile } from './pvwatts-client.js';

describe('bundled PV profiles', () => {
  it('has >= 3 entries covering the three sample sites, with honest labels', () => {
    expect(PV_PROFILES.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(SAMPLE_SITE_PV_PROFILE).sort()).toEqual(['bayview-clinic', 'harbor-school', 'riverside-water']);
    for (const e of PV_PROFILES) {
      expect(e.label).toMatch(/synthetic/i);
      expect(e.label).toMatch(/NOT PVWatts/);
      expect(Number.isFinite(e.lat_deg) && Number.isFinite(e.lon_deg)).toBe(true);
    }
    for (const id of Object.values(SAMPLE_SITE_PV_PROFILE)) expect(PV_PROFILES.some((p) => p.id === id)).toBe(true);
    expect(PV_PROFILES.some((p) => p.id === 'fl-tampa-tmy')).toBe(true);
  });

  it('each profile matches the PvProfile contract', () => {
    for (const { id } of PV_PROFILES) {
      const p = getPvProfile(id);
      expect(p.dc_kwh_per_kwdc).toHaveLength(8760);
      expect(p.time_basis).toBe('LST hour-beginning');
      expect(p.data_tier).toBe('synthetic-fallback');
      expect(p.source).toMatch(/^S\d\d$/);
      expect(p.system_loss_applied).toBe(0.14);
      expect(p.ac_kwh_per_kwdc).toBeNull();
      expect(Number.isInteger(p.utc_offset_h)).toBe(true);
      let max = 0;
      for (const v of p.dc_kwh_per_kwdc) { expect(v).toBeGreaterThanOrEqual(0); if (v > max) max = v; }
      expect(max).toBeLessThan(1.0); // kWh per kWdc per hour cannot exceed 1 after 14 % losses and heat
      expect(max).toBeGreaterThan(0.5);
    }
  });

  it('throws UNKNOWN_PV_PROFILE for an unknown id', () => {
    try { getPvProfile('nope'); throw new Error('should have thrown'); } catch (e) { expect(e.code).toBe('UNKNOWN_PV_PROFILE'); }
  });
});

describe('resolvePvProfile', () => {
  const live = { id: 'pvwatts-v8', label: 'PVWatts V8', system_loss_applied: 0.14, dc_kwh_per_kwdc: new Array(8760).fill(0.1) };

  it('uses the bundled profile with no warning by default', () => {
    const r = resolvePvProfile({ profile_id: 'fl-tampa-tmy', profile: null, live_requested: false });
    expect(r.profile.id).toBe('fl-tampa-tmy');
    expect(r.warnings).toEqual([]);
  });

  it('uses a valid inline live profile', () => {
    const r = resolvePvProfile({ profile_id: 'fl-tampa-tmy', profile: live, live_requested: true });
    expect(r.profile.label).toBe('PVWatts V8');
    expect(r.warnings).toEqual([]);
  });

  it('live requested but no profile => bundled + PV_LIVE_FALLBACK (REQ-ENG-03 AC3)', () => {
    const r = resolvePvProfile({ profile_id: 'md-baltimore-tmy', profile: null, live_requested: true });
    expect(r.profile.id).toBe('md-baltimore-tmy');
    expect(r.warnings.map((w) => w.code)).toEqual(['PV_LIVE_FALLBACK']);
  });

  it('a malformed inline profile falls back with the warning', () => {
    const r = resolvePvProfile({ profile_id: 'az-phoenix-tmy', profile: { dc_kwh_per_kwdc: [1, 2, 3] }, live_requested: true });
    expect(r.profile.id).toBe('az-phoenix-tmy');
    expect(r.warnings[0].code).toBe('PV_LIVE_FALLBACK');
  });
});

describe('fetchLiveProfile (mocked fetch)', () => {
  const okProfile = { id: 'pvwatts-v8', dc_kwh_per_kwdc: new Array(8760).fill(0) };
  const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  it('returns the profile on success and posts only the documented fields', async () => {
    const f = vi.fn(async () => resp(200, { ok: true, profile: okProfile }));
    const params = { lat_deg: 27.95, lon_deg: -82.46, tilt_deg: 20, azimuth_deg: 180, losses_fraction: 0.14 };
    const r = await fetchLiveProfile(params, { fetchImpl: f });
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe('/api/pvwatts');
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual(params);
  });

  it('never throws: 503, 429, bad shape, and network failure map to ok:false', async () => {
    const r503 = await fetchLiveProfile({}, { fetchImpl: async () => resp(503, { error: { code: 'NOT_CONFIGURED', message: 'm' } }) });
    expect(r503).toEqual({ ok: false, code: 'NOT_CONFIGURED', message: 'm' });
    const r429 = await fetchLiveProfile({}, { fetchImpl: async () => resp(429, { error: { code: 'RATE_LIMITED', message: 'm' } }) });
    expect(r429.ok).toBe(false);
    const rBad = await fetchLiveProfile({}, { fetchImpl: async () => resp(200, { ok: true, profile: { dc_kwh_per_kwdc: [1] } }) });
    expect(rBad.code).toBe('BAD_RESPONSE_SHAPE');
    const rNet = await fetchLiveProfile({}, { fetchImpl: async () => { throw new TypeError('offline'); } });
    expect(rNet).toMatchObject({ ok: false, code: 'NETWORK_ERROR' });
    const rNoJson = await fetchLiveProfile({}, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => { throw new Error('x'); } }) });
    expect(rNoJson).toMatchObject({ ok: false, code: 'HTTP_500' });
  });
});
