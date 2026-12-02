// END-TO-END PIPELINE (no browser): sample site -> optional mocked live PV -> runAnalysis -> buildProposalCopy -> banned-phrase scan.
// fetch is stubbed: any real network attempt fails the test. No API keys are used or needed. Owner: qa-test-engineer (Hana).
// Traces: REQ-ENG-14, REQ-ECO-08, REQ-PRO-01, REQ-PRO-04, REQ-DAT-03, REQ-ENG-03, REQ-ENG-12, REQ-DASH-01.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { loadSampleSite, SAMPLE_SITES } from '../src/data/sample-site/index.js';
import { runAnalysis } from '../src/engine/index.js';
import { buildProposalCopy, SECTION_IDS, DISCLAIMER } from '../src/proposal/copy.js';
import { BANNED_PHRASES, scanBanned } from '../src/content/banned.js';
import { resolveResultKey } from '../src/proposal/format.js';
import { fetchLiveProfile } from '../src/data/pv/pvwatts-client.js';
import Proposal from '../src/proposal/Proposal.jsx';

// Independent banned list (not imported) so a silent edit of banned.js cannot weaken this test. REQ-ECO-08, docs/09 section 9.3.
const BANNED = ['carbon neutral', 'carbon-neutral', 'zero emissions', 'zero-emissions', 'net zero', 'net-zero', 'risk-free', 'risk free', 'guarantee'];
const textOf = (copy) => [copy.disclaimer, ...copy.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.claims.flatMap((c) => [c.text, c.caveat ?? ''])])].join('\n').toLowerCase();

let fetchSpy;
beforeEach(() => { fetchSpy = vi.fn(async () => { throw new Error('network access in a test'); }); vi.stubGlobal('fetch', fetchSpy); });

describe.each(SAMPLE_SITES.map((s) => s.id))('pipeline: %s', (id) => {
  const s = loadSampleSite(id);
  const result = runAnalysis(s.site, s.design, s.assumptions);
  const copy = buildProposalCopy(result, s.assumptions);

  it('engine result is ok and the whole pipeline made zero network requests', () => {
    expect(result.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 60000);
  it('proposal copy: all 12 section ids in order (bess_fire_safety may be absent only for outdoor siting), disclaimer present', () => {
    const ids = copy.sections.map((x) => x.id);
    const expected = SECTION_IDS.filter((x) => x !== 'bess_fire_safety' || s.design.bess.siting === 'indoor' || ids.includes(x));
    expect(ids).toEqual(expected);
    expect(copy.disclaimer).toBe(DISCLAIMER);
    expect(DISCLAIMER.toLowerCase()).toMatch(/not .*(legal|tax|engineering)|sign-off|advice/);
  });
  it('no banned phrase anywhere in the proposal copy (independent list AND the shipped scanner)', () => {
    const t = textOf(copy);
    for (const b of BANNED) expect(t.includes(b), `banned phrase "${b}" in proposal for ${id}`).toBe(false);
    expect(scanBanned(t)).toEqual([]);
    expect(BANNED_PHRASES.length).toBeGreaterThanOrEqual(5);
  });
  it('rendered Proposal markup also has no banned phrase and says synthetic sample, not a real facility (REQ-DAT-03 AC3)', () => {
    const html = renderToStaticMarkup(React.createElement(Proposal, { result, assumptions: s.assumptions, branding: { company_name: 'QA Co', logo_data_url: null, accent_color: '#1a5fb4', prepared_for: 'Test Client', date_iso: '2026-12-02' } })).toLowerCase();
    for (const b of BANNED) expect(html.includes(b), `banned "${b}" in rendered proposal`).toBe(false);
    expect(html).toContain('not a real facility');
    expect(html).toContain('upper bound');
  });
  it('every claim has resultKey, dataTier equal to the Result tier, and the resultKey resolves to a defined Result value', () => {
    let n = 0;
    for (const sec of copy.sections) for (const c of sec.claims) {
      n++;
      expect(typeof c.resultKey).toBe('string');
      expect(c.dataTier).toBe(result.labels.load_tier);
      expect(resolveResultKey(result, c.resultKey), `${sec.id}: ${c.resultKey}`).not.toBeUndefined();
      expect(c.text).not.toMatch(/NaN|undefined|Infinity|\[object/);
    }
    expect(n).toBeGreaterThan(20);
  });
  it('mandatory caveats: survival (TMY/no genset failure), demand savings (upper bound), avoided emissions (non-baseload), ITC (tax advisor)', () => {
    const claims = copy.sections.flatMap((x) => x.claims);
    const by = (re) => claims.filter((c) => re.test(c.resultKey));
    for (const c of by(/^outage\.fraction_survived$/)) expect(c.caveat, c.text).toBeTruthy();
    for (const c of by(/demand_savings/)) expect((c.caveat ?? '') + c.text, c.text).toMatch(/upper bound/i);
    for (const c of by(/^emissions\.avoided/)) expect((c.caveat ?? '') + c.text).toMatch(/non-baseload/i);
    for (const c of by(/^finance\.itc/)) expect(c.caveat, c.text).toMatch(/tax advisor/i);
  });
  it('deterministic copy: building the copy twice gives identical output', () => {
    expect(JSON.stringify(buildProposalCopy(result, s.assumptions))).toBe(JSON.stringify(copy));
  });
});

describe('pipeline with a mocked live PVWatts response (REQ-ENG-03)', () => {
  it('consented fetch -> inline profile -> engine labels the source; a 429 falls back to the bundled profile with a warning', async () => {
    const s = loadSampleSite('bayview-clinic');
    const bundled = s.site.pv.profile_id;
    const prof = { id: 'live', label: 'PVWatts V8', source: 'S11', dc_kwh_per_kwdc: new Array(8760).fill(0).map((_, h) => (h % 24 >= 7 && h % 24 <= 17 ? 0.2 : 0)), system_loss_applied: 0.14, inverter_eff: 0.96, lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, time_basis: 'LST hour-beginning', tilt_deg: 20, azimuth_deg: 180, ac_kwh_per_kwdc: null };
    const ok = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, profile: prof }) }));
    const live = await fetchLiveProfile({ lat_deg: 27.95, lon_deg: -82.46 }, { fetchImpl: ok });
    expect(live.ok).toBe(true);
    expect(ok).toHaveBeenCalledTimes(1);
    expect(ok.mock.calls[0][0]).toBe('/api/pvwatts');
    // the request body must carry only the documented fields (no load data, no site name)
    expect(Object.keys(JSON.parse(ok.mock.calls[0][1].body)).sort()).toEqual(['lat_deg', 'lon_deg']);
    s.site.pv = { profile_id: bundled, profile: live.profile, live_requested: true };
    const r = runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false, fast: true });
    expect(r.ok).toBe(true);
    expect(r.labels.pv_source_label).toMatch(/PVWatts/i);

    const bad = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ error: { code: 'RATE_LIMITED', message: 'slow down' } }) }));
    const failed = await fetchLiveProfile({ lat_deg: 27.95, lon_deg: -82.46 }, { fetchImpl: bad });
    expect(failed.ok).toBe(false);
    const s2 = loadSampleSite('bayview-clinic');
    s2.site.pv = { profile_id: bundled, profile: null, live_requested: true };
    const r2 = runAnalysis(s2.site, s2.design, s2.assumptions, { include_hourly: false, fast: true });
    expect(r2.ok).toBe(true);
    expect(r2.warnings.some((w) => w.code === 'PV_LIVE_FALLBACK')).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  }, 60000);
});

describe('REQ-DAT-03 AC2: Bayview totals against docs/artifacts/site-notes.md (+-2 %)', () => {
  it('annual load ~1.26 GWh, peak ~291 kW, critical average ~66 kW', () => {
    const s = loadSampleSite('bayview-clinic');
    const r = runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false });
    const within = (v, ref) => Math.abs(v - ref) / ref <= 0.02;
    expect(within(r.annual.load_kwh, 1.26e6), `load ${r.annual.load_kwh}`).toBe(true);
    expect(within(r.annual.peak_kw, 291), `peak ${r.annual.peak_kw}`).toBe(true);
    expect(within(r.annual.critical_kwh / 8760, 66), `critical avg ${r.annual.critical_kwh / 8760}`).toBe(true);
  }, 60000);
});
