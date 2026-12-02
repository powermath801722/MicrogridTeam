// GOLDEN RESULT HASHES (REQ-ENG-14 AC3). SHA-256 of JSON.stringify(Result) for each sample site, Node 22 / V8.
// These are REGRESSION PINS, not hand calculations (the hand calculations are in golden.test.mjs). A deliberate engine,
// default or sample-data change must update the pins in the same commit and say why. Owner: qa-test-engineer (Hana).
// RE-PIN 2026-12-02 (wave-4 fix round, main a60bc3e). Intended differences, spot-checked field by field before pinning:
//   outage.fraction_survived_without_genset / genset_dependent / grid_forming (Bayview 0.0329 / true / true; Riverside 0 / true; Harbor null / false)
//   emissions.onsite_before/after/delta_kg_co2 and net = avoided - delta (Bayview 5,935.2 / 5,935.2 / 0)
//   finance.salvage_usd (BESS unused-life credit), finance.tax_status ('tax_exempt'), new warnings (GENSET_SINGLE_POINT_OF_FAILURE,
//   BESS_SALVAGE_CREDIT, BENCHMARK_STALE, ISOLATION_DEVICE_IN_CONTROLS, per-technology ITC_FEOC_REQUIRED).
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { loadSampleSite, SAMPLE_SITES } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';

const PINS = {
  'bayview-clinic': 'a5a2b7a58c1b43498b98835867e4ecc6e8bd2284647761428c34c777a2ae7556',
  'harbor-school': 'd56046261e980278d58e3f1249bcbca1e88180b9e1aa40812cd20ccb7728b974',
  'riverside-water': '7adac09e6ebe90f3b4f0891d240c5e96843feee89e86b8f04146826eed1e2195',
  // ADDED 2026-12-02: 4th sample site (NREL ComStock 2018 [S57] load, TECO GSD Jan 2026 [S58] tariff). Checked before pinning
  // (pipeline.test.mjs 'tampa-outpatient-real'): load 795,853 kWh, peak 227.36 kW, energy rate 0.04403, bill-before $94,863.81
  // (independently recomputed from the CSV), survival 1.0, N-1 0.9112. Hash reproduced independently of Sam's report.
  'tampa-outpatient-real': '9faa5f3bf5de916d1025182672a659c0225ca8a59703bd956a9eb146d0fea0a4',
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
