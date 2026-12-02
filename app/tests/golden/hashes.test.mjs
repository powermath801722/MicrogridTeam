// GOLDEN RESULT HASHES (REQ-ENG-14 AC3). SHA-256 of JSON.stringify(Result) for each sample site, Node 22 / V8.
// These are REGRESSION PINS, not hand calculations (the hand calculations are in golden.test.mjs). A deliberate engine,
// default or sample-data change must update the pins in the same commit and say why. Owner: qa-test-engineer (Hana).
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { loadSampleSite, SAMPLE_SITES } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';

const PINS = {
  'bayview-clinic': '0f09f33fe9aa653c73b112ac59a5a38b62b230ab4f4a80ed0d7eaddf5b240186',
  'harbor-school': '788ec3a806edd9e736814156a8272bfadfd142aa0410013aa006c2cef2c7a1e4',
  'riverside-water': 'd5edcb51d2d70c6c1d1e7564eeadd18adf8bd7c0323d3ea57b59f8bf040234d8',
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
  it('performance (REQ-DASH-04 / ADR 3.12 budget 500 ms per runAnalysis in Node): measured, hard-fails only above 1,500 ms', () => {
    const s = loadSampleSite('bayview-clinic');
    runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false }); // warm-up (JIT)
    const t0 = performance.now();
    runAnalysis(s.site, s.design, s.assumptions);
    const ms = performance.now() - t0;
    console.log(`[perf] Bayview runAnalysis = ${ms.toFixed(0)} ms (budget 500 ms)`);
    expect(ms).toBeLessThan(1500);
  }, 60000);
});
