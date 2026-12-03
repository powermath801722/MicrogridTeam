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
import { BANNERS } from '../src/content/ui.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  it('rendered Proposal markup also has no banned phrase and says "a sample or modelled load profile, not this facility\'s own meter data" (REQ-DAT-03 AC3, reworded)', () => {
    const html = renderToStaticMarkup(React.createElement(Proposal, { result, assumptions: s.assumptions, branding: { company_name: 'QA Co', logo_data_url: null, accent_color: '#1a5fb4', prepared_for: 'Test Client', date_iso: '2026-12-02' } })).toLowerCase();
    for (const b of BANNED) expect(html.includes(b), `banned "${b}" in rendered proposal`).toBe(false);
    const plain = html.replace(/&#x27;|&#39;|&apos;/g, "'");
    expect(plain).toContain("a sample or modelled load profile, not this facility's own meter data");
    expect(plain).not.toContain('synthetic sample, not a real facility');
    expect(plain).not.toContain('not a real facility');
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
    // v1-feedback #8: the survival caveat is ONE section caveat (sectionCaveats.resilience). Resilience-section claims carry no per-claim
    // caveat; exec-summary claims carry only the short pointer (red-team F-4) that sends the reader to the Resilience section.
    expect(copy.sectionCaveats.resilience, 'section survival caveat').toMatch(/typical weather year/i);
    expect(copy.sectionCaveats.resilience).toMatch(/not a promise/i);
    const resilience = copy.sections.find((x) => x.id === 'resilience');
    for (const c of resilience.claims.filter((k) => /^outage\./.test(k.resultKey))) expect(c.caveat, `v1-feedback #8: no per-claim repeat in Resilience: ${c.text}`).toBeNull();
    const exec = copy.sections.find((x) => x.id === 'executive_summary');
    for (const c of exec.claims.filter((k) => /^outage\.fraction_survived/.test(k.resultKey))) expect(c.caveat, c.text).toMatch(/see Resilience/i);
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

describe('REQ-DAT-03 AC3: screening banner wording', () => {
  it("BANNERS.synthetic is exactly the PM-approved sentence and has no banned phrase", () => {
    expect(BANNERS.synthetic).toBe("SCREENING ESTIMATE: the load is a sample or a modelled profile, not this facility's own meter data. See the data sources.");
    expect(scanBanned(BANNERS.synthetic.toLowerCase())).toEqual([]);
    for (const b of BANNED) expect(BANNERS.synthetic.toLowerCase().includes(b)).toBe(false);
  });
});

describe('tampa-outpatient-real [REQ-DAT-03]: sanity, cross-checks against docs/artifacts/real, independent bill', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const real = path.resolve(here, '../../docs/artifacts/real');
  const rows = fs.readFileSync(path.join(real, 'hillsborough-outpatient-2018-8760.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(','));
  const csvLoad = rows.map((r) => Number(r[1]));
  const csvCrit = rows.map((r) => Number(r[2]));
  const tariffJson = JSON.parse(fs.readFileSync(path.join(real, 'teco-gsd-jan2026-tariff.json'), 'utf8'));
  const s = loadSampleSite('tampa-outpatient-real');
  const r = runAnalysis(s.site, s.design, s.assumptions);

  it('CSV has 8,760 rows; annual kWh and peak equal the CSV and the README (795,853 kWh, 227.4 kW)', () => {
    expect(csvLoad).toHaveLength(8760);
    const csvKwh = csvLoad.reduce((a, b) => a + b, 0);
    const csvPeak = Math.max(...csvLoad);
    expect(Math.abs(csvKwh - 795853) / 795853).toBeLessThan(0.0005);
    expect(csvPeak).toBeCloseTo(227.4, 1);
    expect(s.site.load.hourly_kw).toHaveLength(8760);
    expect(Math.abs(s.site.load.hourly_kw.reduce((a, b) => a + b, 0) - csvKwh)).toBeLessThan(0.5);
    expect(Math.abs(r.annual.load_kwh - csvKwh)).toBeLessThan(0.5);
    expect(Math.abs(r.annual.peak_kw - csvPeak)).toBeLessThan(0.005);
    const critKwh = csvCrit.reduce((a, b) => a + b, 0);
    expect(Math.abs(r.annual.critical_kwh - critKwh)).toBeLessThan(0.5);
    expect(critKwh / 8760).toBeCloseTo(39.2, 0); // README: average critical 39.2 kW
    expect(Math.max(...csvCrit)).toBeCloseTo(94.7, 1); // README: peak critical 94.7 kW
  }, 60000);

  it('hour-by-hour: every sample-site load and critical value equals the CSV (+-0.005 kW)', () => {
    for (let i = 0; i < 8760; i++) {
      expect(Math.abs(s.site.load.hourly_kw[i] - csvLoad[i])).toBeLessThanOrEqual(0.0051);
      expect(Math.abs(s.site.critical.hourly_kw[i] - csvCrit[i])).toBeLessThanOrEqual(0.0051);
    }
  });

  it('tariff in the sample equals the TECO GSD JSON (energy 0.04403, demand 23.74, fixed 34.07); storm surcharge excluded', () => {
    const t = s.site.tariff;
    expect(tariffJson.energy_periods[0].rate_kwh).toBe(0.04403);
    expect(t.energy_periods[0].rate_kwh).toBe(0.04403);
    expect(t.demand.facility_rate_kw).toBe(tariffJson.demand.facility_rate_kw);
    expect(t.demand.facility_rate_kw).toBe(23.74);
    expect(t.fixed_monthly).toBe(34.07);
    // 0.815 + 3.516 + 0.072 = 4.403 c/kWh; the 1.035 c/kWh storm surcharge (ends 2026-08) is NOT in the rate
    const c = tariffJson.components.energy_cents_per_kwh;
    expect((c.energy + c.fuel + c.environmental) / 100).toBeCloseTo(0.04403, 6);
    expect(t.energy_periods[0].rate_kwh).not.toBeCloseTo(0.04403 + 0.01035, 4);
    // demand components: 19.06 + 2.02 + 0.72 + 0.79 + 1.15 = 23.74
    expect(Object.values(tariffJson.components.demand_usd_per_kw).reduce((a, b) => a + b, 0)).toBeCloseTo(23.74, 6);
  });

  it('INDEPENDENT bill-before from hourly CSV and GSD rates (cross-check of $94,864)', () => {
    // bill = 12 x fixed + energy rate x kWh + demand rate x sum of 12 monthly peak kW (hourly, 2018 non-leap calendar).
    //   fixed  = 12 x 34.07                                 =     408.84
    //   energy = 0.04403 x 795,853.15 kWh                   =  35,042.1
    //   demand = 23.74 x 2,517.00 kW (sum of monthly peaks) =  59,753.0
    //   gross  = 95,203.83
    // The engine's baseline bill excludes kWh served by the EXISTING emergency genset (annual.genset_kwh = 7,722.61 kWh,
    // not grid-billed): 0.04403 x 7,722.61 = 340.02, so expected = 95,203.83 - 340.02 = 94,863.81; engine reports 94,863.81.
    const dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let i = 0; let sumPeaks = 0;
    for (const d of dim) { let m = 0; for (let k = 0; k < d * 24; k++) m = Math.max(m, csvLoad[i++]); sumPeaks += m; }
    const kwh = csvLoad.reduce((a, b) => a + b, 0);
    const gross = 12 * 34.07 + 0.04403 * kwh + 23.74 * sumPeaks;
    expect(sumPeaks).toBeCloseTo(2517, 1);
    expect(gross).toBeCloseTo(95203.83, 0);
    const expected = gross - 0.04403 * r.annual.genset_kwh;
    expect(Math.abs(r.annual.bill_before_usd - expected)).toBeLessThan(1);
    expect(r.annual.bill_before_usd).toBeGreaterThan(94800);
    expect(r.annual.bill_before_usd).toBeLessThan(94900);
  }, 60000);

  it('sanity: survival 1.0, N-1 (without genset) 0.9097 (v3: 10 % spinning reserve, V2-15), not genset-dependent, warnings list, tier label', () => {
    expect(r.ok).toBe(true);
    expect(r.outage.fraction_survived).toBe(1);
    expect(r.outage.fraction_survived_without_genset).toBeCloseTo(0.9097, 4);
    expect(r.outage.genset_dependent).toBe(false);
    expect(r.outage.goal.pass).toBe(true);
    expect(r.labels.load_tier).toBe('modelled'); // v1-feedback #9/#13: modelled from public NREL ComStock data, was 'synthetic'
    expect(r.labels.screening).toBe(true);
    expect(r.warnings.map((w) => w.code).sort()).toEqual([
      'BENCHMARK_STALE', 'BESS_SALVAGE_CREDIT', 'DEMAND_SAVINGS_UPPER_BOUND', 'EMISSIONS_AVOIDED_METHOD',
      'ISOLATION_DEVICE_IN_CONTROLS', 'ITC_FEOC_REQUIRED', 'ITC_FEOC_REQUIRED', 'ITC_SOLAR_DEADLINE_BANNER', 'TARIFF_HOLIDAYS_NOT_MODELLED', // ITC_SOLAR_DEADLINE_BANNER: red-team F-1 (v1-feedback #1)
    ]);
    expect(r.warnings.some((w) => w.code === 'GENSET_SINGLE_POINT_OF_FAILURE')).toBe(false);
  }, 60000);
});
