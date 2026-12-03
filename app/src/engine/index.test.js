// index.test.js: runAnalysis composition on the Bayview sample site (integration) + sizing timing.
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { runAnalysis, ENGINE_VERSION, analysisYear, loadSourceLabel, LOAD_SOURCE_LABEL_MAX } from './index.js';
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

describe('fix round v1 regressions (index)', () => {
  const run = (id, mut) => {
    const x = loadSampleSite(id);
    if (mut) mut(x);
    const y = runAnalysis(x.site, x.design, x.assumptions, { include_hourly: false });
    expect(y.ok, JSON.stringify(y.errors)).toBe(true);
    return y;
  };
  const noStorage = (x) => { x.design.bess.kw = 0; x.design.bess.kwh_usable = 0; x.design.bess.kwh_nameplate = 0; };
  const codes = (y) => y.warnings.map((w) => w.code);

  it('REG F-2 N-1: fraction_survived_without_genset is reported and never exceeds fraction_survived; null without a genset', () => {
    const y = run('bayview-clinic');
    const o = y.outage;
    expect(typeof o.fraction_survived_without_genset).toBe('number');
    expect(o.fraction_survived_without_genset).toBeGreaterThanOrEqual(0);
    expect(o.fraction_survived_without_genset).toBeLessThanOrEqual(o.fraction_survived);
    expect(o.genset_dependent).toBe(o.goal.pass && o.fraction_survived_without_genset < o.goal.min_fraction_survived);
    expect(codes(y).includes('GENSET_SINGLE_POINT_OF_FAILURE')).toBe(o.genset_dependent);
    const h = run('harbor-school', (x) => { x.design.genset.source = 'none'; x.design.genset.rated_kw = 0; x.design.genset.tank_gal = 0; });
    expect(h.outage.fraction_survived_without_genset).toBe(null);
    expect(h.outage.genset_dependent).toBe(false);
  });

  it('REG F-2 a genset-only design that meets the goal is flagged genset_dependent with N-1 survival 0', () => {
    const y = run('bayview-clinic', (x) => { noStorage(x); x.design.pv.kwdc = 0; x.site.resilience_goal.min_fraction_survived = 0.5; });
    expect(y.outage.fraction_survived_without_genset).toBe(0);
    if (y.outage.goal.pass) {
      expect(y.outage.genset_dependent).toBe(true);
      const w = y.warnings.find((x) => x.code === 'GENSET_SINGLE_POINT_OF_FAILURE');
      expect(w.severity).toBe('warn');
      expect(w.result_key).toBe('outage.fraction_survived_without_genset');
    } else {
      expect(y.outage.genset_dependent).toBe(false);
    }
  });

  it('REG F-05 outage.grid_forming is carried into the Result (false for PV-only, true with BESS or genset)', () => {
    expect(run('bayview-clinic').outage.grid_forming).toBe(true);
    const pvOnly = run('harbor-school', (x) => { noStorage(x); x.design.genset.source = 'none'; x.design.genset.rated_kw = 0; x.design.genset.tank_gal = 0; x.design.pv.kwdc = 300; });
    expect(pvOnly.outage.grid_forming).toBe(false);
    expect(pvOnly.outage.fraction_survived).toBe(0);
  });

  it('REG F-04 design.bess.grid_forming false makes a battery-only design non-grid-forming; absent defaults to true', () => {
    const noGen = (x) => { x.design.genset.source = 'none'; x.design.genset.rated_kw = 0; x.design.genset.tank_gal = 0; };
    const dflt = run('harbor-school', (x) => { noGen(x); delete x.design.bess.grid_forming; });
    const gfl = run('harbor-school', (x) => { noGen(x); x.design.bess.grid_forming = false; });
    expect(dflt.design.bess.kw).toBeGreaterThan(0);
    expect(dflt.outage.grid_forming).toBe(true);
    expect(gfl.outage.grid_forming).toBe(false);
    expect(gfl.outage.fraction_survived).toBe(0);
    // Grid-connected economics do not depend on grid-forming capability.
    expect(gfl.finance.npv_usd).toBe(dflt.finance.npv_usd);
  });

  it('REG F-01 a user design that drops or replaces the existing emergency genset carries EXISTING_GENSET_REMOVED', () => {
    expect(codes(run('bayview-clinic'))).not.toContain('EXISTING_GENSET_REMOVED');
    const none = run('bayview-clinic', (x) => { x.design.genset.source = 'none'; x.design.genset.rated_kw = 0; x.design.genset.tank_gal = 0; });
    const w = none.warnings.find((x) => x.code === 'EXISTING_GENSET_REMOVED');
    expect(w && w.severity).toBe('warn');
    const repl = run('bayview-clinic', (x) => { x.design.genset.source = 'new'; });
    expect(codes(repl)).toContain('EXISTING_GENSET_REMOVED');
  });

  it('REG F-5 baseline test-run fuel reaches emissions: a do-nothing design has zero on-site delta and no NET_EMISSIONS_INCREASE', () => {
    const y = run('bayview-clinic', (x) => { noStorage(x); x.design.pv.kwdc = 0; });
    expect(y.emissions.onsite_before_kg_co2).toBeGreaterThan(0);
    expect(y.emissions.onsite_delta_kg_co2).toBe(0);
    expect(codes(y)).not.toContain('NET_EMISSIONS_INCREASE');
  });

  it('REG F-9 test runs at the same building load: PV + BESS do not create a spurious fuel credit (Bayview)', () => {
    const y = run('bayview-clinic');
    expect(y.annual.genset_fuel_gal).toBeGreaterThan(0);
    expect(y.emissions.onsite_delta_kg_co2).toBe(0); // emergency-only genset: only tests run, same fuel as the baseline
    const rows = y.finance.cashflows || [];
    expect(rows.length).toBeGreaterThan(0);
    for (const c of rows) if (c.year >= 1) expect(c.fuel_usd === 0).toBe(true); // -0 from finance's sign convention is fine
  });
});

describe('analysis year (Ben relay, Ruth F-7)', () => {
  it('REG F-7 analysis_year: explicit value, else begin_construction year, else null (never the clock)', () => {
    expect(analysisYear({ analysis_year: 2027, itc: { begin_construction: '2025-01-01' } })).toBe(2027);
    expect(analysisYear({ itc: { begin_construction: '2026-03-15' } })).toBe(2026);
    expect(analysisYear({ itc: { begin_construction: null } })).toBe(null);
    expect(analysisYear({})).toBe(null);
  });
});

describe('Henrik relay (Grace F-07)', () => {
  it('REG F-07 design.genset.nfpa110_class reaches gensetWarnings: a Class 96 on a small tank warns', () => {
    const x = loadSampleSite('bayview-clinic');
    x.design.genset.nfpa110_class = 96;
    const y = runAnalysis(x.site, x.design, x.assumptions, { include_hourly: false });
    expect(y.ok, JSON.stringify(y.errors)).toBe(true);
    expect(y.warnings.map((w) => w.code)).toContain('GENSET_TANK_BELOW_NFPA110_CLASS');
  });
});

describe('v1-feedback #9 (red-team F-3)', () => {
  it('REG v1-feedback #9 Result labels carry the load source label', () => {
    // Tampa (modelled ComStock data): the label reaches result.labels verbatim (already trimmed, <= 200 chars).
    const t = loadSampleSite('tampa-outpatient-real');
    const rt = runAnalysis(t.site, t.design, t.assumptions, { include_hourly: false });
    expect(rt.ok, JSON.stringify(rt.errors)).toBe(true);
    expect(typeof rt.labels.load_source_label).toBe('string');
    expect(rt.labels.load_source_label.startsWith('Modelled from NREL public data')).toBe(true);
    expect(rt.labels.load_source_label).toBe(t.site.load.source_label.trim());
    expect(rt.labels.load_source_label.length).toBeLessThanOrEqual(LOAD_SOURCE_LABEL_MAX);
    expect(validateResult(rt).errors || []).toEqual([]);

    // A site without a label: validateSite requires site.load.source_label (1-200 chars), so runAnalysis rejects it
    // before compose; the normalizer that fills result.labels maps every no-label input to null.
    const b = loadSampleSite('bayview-clinic');
    delete b.site.load.source_label;
    const rb = runAnalysis(b.site, b.design, b.assumptions, { include_hourly: false });
    expect(rb.ok).toBe(false);
    expect(rb.labels).toBeUndefined();
    for (const raw of [undefined, null, '', '   ', 42, {}]) expect(loadSourceLabel(raw)).toBe(null);
    expect(loadSourceLabel('  ComStock  ')).toBe('ComStock');
    expect(loadSourceLabel('x'.repeat(250))).toHaveLength(LOAD_SOURCE_LABEL_MAX);
  });
});
