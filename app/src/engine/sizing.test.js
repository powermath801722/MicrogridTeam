import { describe, it, expect } from 'vitest';
import { buildCandidateGrid, runSizing, paretoFront, PV_STEPS, BESS_STEPS } from './sizing.js';
import { loadSampleSite } from '../data/sample-site/index.js';

const { site, design, assumptions } = loadSampleSite('bayview-clinic');

// Toy evaluator: NPV and survival are closed-form in the grid indices (no simulation) so ranking logic is checkable.
function toy(npvOf, survOf) {
  return (s, d) => {
    const capex = d.pv.kwdc * 1000 + d.bess.kwh_usable * 500 + (d.genset.source === 'new' ? 1e5 : 0);
    return { ok: true, capex_usd: capex, npv_usd: npvOf(d), fraction_survived: survOf(d), meets_goal: survOf(d) >= 0.9 };
  };
}

describe('candidate grid', () => {
  const grid = buildCandidateGrid({ site, design, assumptions });
  it('has 10 PV × (1 + 9×3) BESS × 1 genset option (existing only, D1) = 280 candidates in fixed order', () => {
    expect(grid.length).toBe(PV_STEPS * (1 + (BESS_STEPS - 1) * 3) * 1);
    expect(grid.map((c) => c.index)).toEqual(grid.map((_, i) => i));
  });
  it('REG F-01 an existing emergency genset is kept in every candidate (never none, never replaced)', () => {
    for (const id of ['bayview-clinic', 'riverside-water']) {
      const x = loadSampleSite(id);
      const g = buildCandidateGrid(x);
      expect(g.length).toBe(280);
      for (const c of g) {
        expect(c.genset_option).toBe('existing');
        expect(c.design.genset.source).toBe('existing');
        expect(c.design.genset.rated_kw).toBe(x.site.existing_genset.rated_kw);
        expect(c.design.genset.tank_gal).toBe(x.site.existing_genset.tank_gal);
      }
    }
    // Without an existing genset: 'none' and 'new' (10 × 28 × 2 = 560).
    const h = loadSampleSite('harbor-school');
    const gh = buildCandidateGrid(h);
    expect(gh.length).toBe(560);
    expect([...new Set(gh.map((c) => c.genset_option))]).toEqual(['none', 'new']);
  });
  it('REG F-01 runSizing on a site with an existing genset returns only designs that keep it', () => {
    const r = runSizing(site, design, assumptions, { exhaustive: true,
      evaluate: (s, d) => ({ ok: true, capex_usd: d.pv.kwdc, npv_usd: -d.pv.kwdc, fraction_survived: 1, meets_goal: true }) });
    for (const c of [...r.top, ...r.pareto]) expect(c.design.genset.source).toBe('existing');
  });
  it('PV max = roof limit (2,600 m2 × 0.18 = 468 kWdc); BESS max = 4 × average daily critical kWh', () => {
    const maxPv = Math.max(...grid.map((c) => c.design.pv.kwdc));
    expect(maxPv).toBeCloseTo(468, 9);
    const crit = site.critical.hourly_kw.reduce((a, b) => a + b, 0);
    expect(Math.max(...grid.map((c) => c.design.bess.kwh_usable))).toBeCloseTo((4 * crit) / 365, 6);
  });
  it('kW = kWh / duration, nameplate ≥ usable, new genset = 1.25 × critical peak, emergency-only', () => {
    for (const c of grid) {
      if (c.duration_h) expect(c.design.bess.kw * c.duration_h).toBeCloseTo(c.design.bess.kwh_usable, 9);
      else expect(c.design.bess.kw).toBe(0);
      expect(c.design.bess.kwh_nameplate).toBeGreaterThanOrEqual(c.design.bess.kwh_usable);
      expect(c.design.genset.dispatch_mode).toBe('emergency_only');
    }
    const h = loadSampleSite('harbor-school');
    const gh = buildCandidateGrid(h);
    const peak = Math.max(...h.site.critical.hourly_kw);
    const newG = gh.find((c) => c.genset_option === 'new').design.genset;
    expect(newG.rated_kw).toBeCloseTo(1.25 * peak, 9);
    expect(newG.dispatch_mode).toBe('emergency_only');
  });
});

describe('ranking, constraints, Pareto and boundary warnings (toy evaluator, exhaustive)', () => {
  it('budget cap: no returned candidate exceeds it', () => {
    const cap = 900000;
    const r = runSizing(site, design, assumptions, { budget_cap_usd: cap, exhaustive: true,
      evaluate: toy((d) => d.pv.kwdc * 10 + d.bess.kwh_usable, (d) => (d.bess.kwh_usable > 0 ? 1 : 0.5)) });
    for (const c of [...r.top, ...r.pareto]) expect(c.capex_usd).toBeLessThanOrEqual(cap);
    expect(r.top.length).toBe(5);
  });
  it('only candidates meeting the goal are ranked; NPV descending', () => {
    const r = runSizing(site, design, assumptions, { exhaustive: true,
      evaluate: toy((d) => -Math.abs(d.pv.kwdc - 200) - Math.abs(d.bess.kwh_usable - 1000) / 10, (d) => (d.bess.kwh_usable > 500 ? 1 : 0)) });
    for (const c of r.top) expect(c.meets_goal).toBe(true);
    for (let i = 1; i < r.top.length; i++) expect(r.top[i].npv_usd).toBeLessThanOrEqual(r.top[i - 1].npv_usd);
    expect(r.best_design).toBe(r.top[0].design);
  });
  it('best candidate at the PV and BESS upper edges -> boundary warnings', () => {
    const r = runSizing(site, design, assumptions, { exhaustive: true,
      evaluate: toy((d) => d.pv.kwdc + d.bess.kwh_usable, () => 1) });
    const codes = r.boundary_warnings.map((w) => w.code);
    expect(codes).toContain('SIZING_BOUNDARY_PV_MAX');
    expect(codes).toContain('SIZING_BOUNDARY_BESS_MAX');
    expect(r.top[0].on_boundary).toEqual({ pv: true, bess_kwh: true });
  });
  it('interior optimum -> no boundary warnings', () => {
    const r = runSizing(site, design, assumptions, { exhaustive: true,
      evaluate: toy((d) => -Math.abs(d.pv.kwdc - 260) - Math.abs(d.bess.kwh_usable - 1200) / 10, () => 1) });
    expect(r.boundary_warnings).toEqual([]);
  });
  it('paretoFront on a hand toy set', () => {
    const e = [
      { index: 0, npv_usd: 10, fraction_survived: 0.5 },
      { index: 1, npv_usd: 5, fraction_survived: 0.9 },
      { index: 2, npv_usd: 4, fraction_survived: 0.8 }, // dominated by 1
      { index: 3, npv_usd: -1, fraction_survived: 1 },
      { index: 4, npv_usd: 10, fraction_survived: 0.5 }, // duplicate of 0: lower index kept
      { index: 5, npv_usd: 12, fraction_survived: 0.1 },
    ];
    expect(paretoFront(e).map((x) => x.index)).toEqual([3, 1, 0, 5]);
  });
  it('Pareto set from runSizing is non-dominated and sorted by survival desc', () => {
    const r = runSizing(site, design, assumptions, { exhaustive: true,
      evaluate: toy((d) => d.pv.kwdc - d.bess.kwh_usable / 5, (d) => Math.min(1, d.bess.kwh_usable / 2000)) });
    const p = r.pareto;
    for (let i = 1; i < p.length; i++) {
      expect(p[i].fraction_survived).toBeLessThanOrEqual(p[i - 1].fraction_survived);
      expect(p[i].npv_usd).toBeGreaterThan(p[i - 1].npv_usd);
    }
  });
  it('coarse-to-fine finds the same best as exhaustive on a smooth toy objective', () => {
    const ev = toy((d) => -Math.abs(d.pv.kwdc - 300) - Math.abs(d.bess.kwh_usable - 900) / 10, () => 1);
    const a = runSizing(site, design, assumptions, { exhaustive: true, evaluate: ev });
    const b = runSizing(site, design, assumptions, { evaluate: ev });
    expect(b.top[0].npv_usd).toBe(a.top[0].npv_usd);
    expect(b.candidates_evaluated).toBeLessThan(a.candidates_evaluated);
  });
  it('onProgress is called and does not affect results', () => {
    const ev = toy((d) => d.pv.kwdc, () => 1);
    const calls = [];
    const a = runSizing(site, design, assumptions, { evaluate: ev, onProgress: (d, t) => calls.push([d, t]) });
    const b = runSizing(site, design, assumptions, { evaluate: ev });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1][0]).toBe(calls[calls.length - 1][1]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('lazy survival (thunk) gives exactly the same top-5 and Pareto as eager survival', () => {
    const npv = (d) => d.pv.kwdc * 3 - d.bess.kwh_usable + (d.genset.source === 'existing' ? 50 : 0);
    const surv = (d) => Math.min(1, (d.bess.kwh_usable / 2500) + (d.genset.source === 'none' ? 0 : 0.5));
    const eager = toy(npv, surv);
    let calls = 0;
    const lazy = (s, d, a) => { const r = eager(s, d, a); return { ok: true, capex_usd: r.capex_usd, npv_usd: r.npv_usd, survival: () => { calls++; return { fraction_survived: r.fraction_survived, meets_goal: r.meets_goal }; } }; };
    const k = (x) => JSON.stringify([x.top, x.pareto]);
    const a = runSizing(site, design, assumptions, { exhaustive: true, evaluate: eager });
    const b = runSizing(site, design, assumptions, { exhaustive: true, evaluate: lazy });
    expect(k(b)).toBe(k(a));
    expect(calls).toBeLessThan(b.candidates_evaluated);
  });
});
