// index.test.js: runAnalysis composition on the Bayview sample site (integration) + sizing timing.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { runAnalysis, ENGINE_VERSION } from './index.js';
import { runSizing } from './sizing.js';
import { validateResult } from './schema.js';
import { loadSampleSite, SAMPLE_SITES } from '../data/sample-site/index.js';

const nowMs = () => Number(process.hrtime.bigint()) / 1e6; // monotonic clock allowed by the ADR §0.4 grep
const sha = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

describe('runAnalysis on Bayview (integration)', () => {
  const { site, design, assumptions } = loadSampleSite('bayview-clinic');
  const r = runAnalysis(site, design, assumptions);

  it('returns ok result/1 that passes validateResult', () => {
    expect(r.ok).toBe(true);
    expect(r.engine_version).toBe(ENGINE_VERSION);
    const v = validateResult(r);
    expect(v.errors || []).toEqual([]);
  });
  it('hourly energy balance to 1e-6 kWh in every hour of the Result', () => {
    const H = r.hourly;
    let worst = 0;
    for (let h = 0; h < 8760; h++) {
      const d = H.pv_ac_kw[h] + H.bess_discharge_kw[h] + H.genset_kw[h] + H.grid_import_kw[h]
        - (H.load_kw[h] + H.bess_aux_kw[h] + H.bess_charge_kw[h] + H.grid_export_kw[h] + H.curtail_kw[h]);
      worst = Math.max(worst, Math.abs(d));
    }
    expect(worst).toBeLessThan(1e-6);
  });
  it('monthly peak after <= target and <= peak before; demand savings labelled upper bound', () => {
    for (const m of r.monthly) {
      expect(m.peak_kw_after).toBeLessThanOrEqual(m.target_kw + 1e-6);
      expect(m.peak_kw_after).toBeLessThanOrEqual(m.peak_kw_before + 1e-9);
    }
    expect(r.labels.demand_savings_basis).toMatch(/upper bound/);
    expect(r.warnings.map((w) => w.code)).toContain('DEMAND_SAVINGS_UPPER_BOUND');
  });
  it('emergency-only existing genset runs only its 52 test hours grid-connected', () => {
    expect(r.annual.genset_hours).toBe(52);
  });
  it('outage: 8,760 starts, 336-point curve, value at D equals fraction survived, goal pass/fail stated', () => {
    expect(r.outage.starts_evaluated).toBe(8760);
    expect(r.outage.survival_by_duration.length).toBe(336);
    expect(r.outage.survival_by_duration[r.outage.duration_h - 1]).toBe(r.outage.fraction_survived);
    expect(typeof r.outage.goal.pass).toBe('boolean');
  });
  it('yearly has horizon entries; finance and emissions are present; no typed arrays', () => {
    expect(r.yearly.length).toBe(25);
    expect(r.yearly[0].year).toBe(1);
    expect(typeof r.finance.npv_usd).toBe('number');
    expect(r.emissions.subregion).toBe('FRCC');
    expect(Array.isArray(r.hourly.soc)).toBe(true);
  });
  it('determinism: identical SHA-256 of the Result JSON on a second run; inputs not mutated', () => {
    const frozen = loadSampleSite('bayview-clinic');
    const before = sha(frozen);
    const r2 = runAnalysis(frozen.site, frozen.design, frozen.assumptions);
    expect(sha(r2)).toBe(sha(r));
    expect(sha(frozen)).toBe(before);
  });
  it('single run timing (budget 500 ms in Node 22; logged)', () => {
    const t0 = nowMs();
    runAnalysis(site, design, assumptions);
    const ms = nowMs() - t0;
    console.log(`[timing] runAnalysis bayview full: ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(1000); // 2x margin on CI hardware (REQ-BLD-04 AC2)
  });
  it('validation errors return ok:false without throwing', () => {
    const bad = loadSampleSite('bayview-clinic');
    bad.design.bess.kwh_usable = bad.design.bess.kwh_nameplate + 1;
    const x = runAnalysis(bad.site, bad.design, bad.assumptions);
    expect(x.ok).toBe(false);
    expect(x.errors.length).toBeGreaterThan(0);
  });
  it('regression BASELINE_GENSET_TEST_SAVINGS: a do-nothing design (existing genset only) has zero bill savings and NPV', () => {
    const x = loadSampleSite('bayview-clinic');
    x.design.pv.kwdc = 0;
    x.design.bess.kwh_usable = 0; x.design.bess.kwh_nameplate = 0; x.design.bess.kw = 0;
    const y = runAnalysis(x.site, x.design, x.assumptions, { include_hourly: false });
    expect(y.ok).toBe(true);
    expect(y.annual.bill_savings_usd).toBe(0);
    expect(y.finance.npv_usd).toBe(0);
  });
  it('every sample site runs ok', () => {
    for (const s of SAMPLE_SITES) {
      const x = loadSampleSite(s.id);
      const y = runAnalysis(x.site, x.design, x.assumptions, { include_hourly: false });
      expect(y.ok, `${s.id}: ${JSON.stringify(y.errors)}`).toBe(true);
    }
  });
});

describe('runSizing on Bayview (real engine)', () => {
  it('completes, respects the budget cap and reports timing (target 3 s)', () => {
    const { site, design, assumptions } = loadSampleSite('bayview-clinic');
    const t0 = nowMs();
    const s = runSizing(site, design, assumptions, { budget_cap_usd: 1600000 });
    const ms = nowMs() - t0;
    console.log(`[timing] runSizing bayview: ${Math.round(ms)} ms, evaluated ${s.candidates_evaluated}, top ${s.top.length}, pareto ${s.pareto.length}`);
    if (s.top[0]) console.log('[sizing] best', JSON.stringify(s.top[0].sizes), s.top[0].npv_usd, s.top[0].fraction_survived, s.top[0].capex_usd);
    console.log('[sizing] warnings', s.warnings.concat(s.boundary_warnings).map((w) => w.code).join(','));
    for (const c of [...s.top, ...s.pareto]) expect(c.capex_usd).toBeLessThanOrEqual(1600000);
    expect(s.top.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(6000); // 2x margin over the 3 s budget (REQ-ENG-13 AC1)
  }, 60000);
});
