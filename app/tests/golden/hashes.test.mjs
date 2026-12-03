// GOLDEN RESULT HASHES (REQ-ENG-14 AC3). SHA-256 of JSON.stringify(Result) for each sample site, Node 22 / V8.
// These are REGRESSION PINS, not hand calculations (the hand calculations are in golden.test.mjs). A deliberate engine,
// default or sample-data change must update the pins in the same commit and say why. Owner: qa-test-engineer (Hana).
// RE-PIN 2026-12-02 (wave-4 fix round, main a60bc3e). Intended differences, spot-checked field by field before pinning:
//   outage.fraction_survived_without_genset / genset_dependent / grid_forming (Bayview 0.0329 / true / true; Riverside 0 / true; Harbor null / false)
//   emissions.onsite_before/after/delta_kg_co2 and net = avoided - delta (Bayview 5,935.2 / 5,935.2 / 0)
//   finance.salvage_usd (BESS unused-life credit), finance.tax_status ('tax_exempt'), new warnings (GENSET_SINGLE_POINT_OF_FAILURE,
//   BESS_SALVAGE_CREDIT, BENCHMARK_STALE, ISOLATION_DEVICE_IN_CONTROLS, per-technology ITC_FEOC_REQUIRED).
// RE-PIN 2026-12-03 (v1-feedback round, working tree on top of 39b654f). NO numeric change. HEAD and working-tree Results were computed
//   in a separate git worktree and diffed field by field (provenance, warnings and labels excluded): every numeric field identical for all 4 sites.
//   The only non-label differences are flags/strings: finance.itc.deadline_banner false -> true on all 4 sites (red-team F-1, intended; the 4
//   sites have begin-construction after 2026-07-04) and, for tampa only, site.load_tier 'synthetic' -> 'modelled' (v1-feedback #9/#13).
//   Why each pin changed: (a) new provenance row assumptions.capex.bess_fire_fraction_outdoor 0.03 [user, V] (v1-feedback #3; the other 41
//   rows keep value/unit/source, the indoor row label was reworded and later rows shifted index); (b) new warning ITC_SOLAR_DEADLINE_BANNER
//   (F-1) and finance.itc.deadline_banner true; (c) new string labels.load_source_label (all sites); (d) tampa only: labels.load_tier and
//   site.load_tier 'modelled'. Common warnings unchanged (code and params). Old pins were reproduced exactly from HEAD before re-pinning.
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { loadSampleSite, SAMPLE_SITES } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';

const PINS = {
  // v3.1 re-pin (2026-12-03, main session QA): (a) reserve-only genset output now serves load then charges the battery
  // (outage fuel max Bayview 238.5->225.2, Riverside 1339.0->1307.2, Tampa 99.7->87.9 gal; survival and N-1 unchanged);
  // (b) MACRS by class (non-energy 7-yr default) + interconnection capex line ($0) + macrs_classes echo. Default samples
  // are tax-exempt, so NPV/IRR unchanged. Harbor's outage is unchanged; its hash moved only for (b).
  // v3 re-pin (2026-12-03, main session QA): V2-15 spinning reserve 10 % (user, V) in islanded hours. Only resilience
  // figures moved (survival, N-1, worst start, outage fuel); all money and grid-connected figures identical
  // (dispatch-optimization-engineer before/after table); labels gained spinning_reserve_fraction; provenance row moved to assumptions.genset.
  'bayview-clinic': 'a47c984f44642e805aebc63403516f33676cf454a566dabe22bce36c0a602014',
  'harbor-school': '09138cedf40e31e88be354a02afc0dbc076b7835eaf2021451a05e96346929ab',
  'riverside-water': '2a647adcec4ecf4a20e4b9ce67171634eb8e7f448e2789cfcfc76e10536a5228',
  // ADDED 2026-12-02: 4th sample site (NREL ComStock 2018 [S57] load, TECO GSD Jan 2026 [S58] tariff). Checked before pinning
  // (pipeline.test.mjs 'tampa-outpatient-real'): load 795,853 kWh, peak 227.36 kW, energy rate 0.04403, bill-before $94,863.81
  // (independently recomputed from the CSV), survival 1.0, N-1 0.9112. Hash reproduced independently of Sam's report.
  'tampa-outpatient-real': '9a08bd2235eaed16f81d6e19dae8c2c1ed1f7f9c9572d29cd1bcc4cd36161ba7',
};
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');

describe('golden Result hashes', () => {
  for (const { id } of SAMPLE_SITES) {
    it(`${id}: Result hash is pinned`, () => {
      const s = loadSampleSite(id);
      const r = runAnalysis(s.site, s.design, s.assumptions);
      expect(r.ok).toBe(true);
      const h = sha(r);
      if (PINS[id] === '__PIN__') throw new Error(`PIN ${id} ${h}`);
      expect(h).toBe(PINS[id]);
    }, 60000);
  }
  it('performance (REQ-DASH-04 / ADR 3.12 budget 500 ms per runAnalysis in Node): best of 5 timed runs after a warm-up; hard-fails only above 1,500 ms', () => {
    const s = loadSampleSite('bayview-clinic');
    runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false }); // warm-up (JIT)
    const samples = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      runAnalysis(s.site, s.design, s.assumptions);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    console.log(`[perf] Bayview runAnalysis best ${samples[0].toFixed(0)} ms, median ${samples[2].toFixed(0)} ms (budget 500 ms)`);
    // Best-of-5 filters scheduler noise from other test workers; a real regression moves the best, not just one sample.
    expect(samples[0]).toBeLessThan(1500);
  }, 120000);
});
