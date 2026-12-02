// PROPERTY / INVARIANT tests over several seeded random cases (mulberry32; the seed is in every test name).
// Traces: REQ-ENG-01, -05, -07, -08, -09, -10, -11, -12, -14. Owner: qa-test-engineer (Hana).
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { mulberry32, range } from '../helpers/rng.mjs';
import { CAL, N, battery, genset, series, sum, max } from '../helpers/fixtures.mjs';
import { runDispatch } from '../../src/engine/dispatch.js';
import { simulateOutages } from '../../src/engine/outage.js';
import { testSchedule } from '../../src/engine/genset.js';
import { buildRateIndex } from '../../src/engine/tariff.js';
import { loadSampleSite, SAMPLE_SITES } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';

const SEEDS = [11, 22, 33, 44, 55];
const TOL = 1e-6;

function randomCase(seed) {
  const rnd = mulberry32(seed);
  const { site } = loadSampleSite('bayview-clinic');
  const tariff = site.tariff;
  const base = range(rnd, 40, 160), amp = range(rnd, 0, 120);
  const load = series((h, hod) => Math.max(1, base + amp * Math.sin(((hod - 6) / 24) * 2 * Math.PI) + range(rnd, -15, 15)));
  const crit = series((h) => load[h] * range(rnd, 0.3, 0.6));
  const pvPeak = rnd() < 0.8 ? range(rnd, 20, 400) : 0;
  const pv = series((h, hod) => (hod >= 7 && hod <= 17 ? pvPeak * Math.sin(((hod - 6.5) / 11) * Math.PI) * range(rnd, 0.3, 1) : 0));
  const kwhU = rnd() < 0.85 ? range(rnd, 50, 1500) : 0;
  const bat = kwhU > 0 ? battery({ kwh_usable: kwhU, kwh_nameplate: kwhU * 1.1, kw: range(rnd, 20, 300), rte_ac: range(rnd, 0.8, 0.92), soc_min: 0.1, aux_fraction: 0.005 }) : null;
  const gen = rnd() < 0.7 ? genset({ rated_kw: range(rnd, 40, 300), tank_gal: range(rnd, 50, 800) }) : null;
  const caps = [null, 0, 50];
  const dispatch = { peak_shaving: rnd() < 0.7, allow_export: rnd() < 0.7, export_cap_kw: caps[Math.floor(rnd() * 3)], islanded_strategy: rnd() < 0.5 ? 'LF' : 'CC' };
  const tests = gen ? testSchedule({ calendar: CAL, test_hours_per_yr: 52 }) : new Uint8Array(N);
  return { load, crit, pv, bat, gen, dispatch, tests, tariff, ri: buildRateIndex({ tariff, calendar: CAL }), kwhU };
}
const runCase = (c) => runDispatch({ calendar: CAL, load_kw: c.load, critical_kw: c.crit, pv_ac_kw: c.pv, battery: c.bat, genset: c.gen, rate_index: c.ri, tariff: c.tariff, dispatch: c.dispatch, test_hours: c.tests });

describe.each(SEEDS)('runDispatch invariants, seed %i', (seed) => {
  const c = randomCase(seed);
  const r = runCase(c);
  const hh = r.hourly;

  it(`[seed ${seed}] 8,760 hourly steps, all finite, non-negative flows`, () => {
    for (const k of ['pv_ac_kw', 'bess_charge_kw', 'bess_discharge_kw', 'genset_kw', 'grid_import_kw', 'grid_export_kw', 'curtail_kw', 'soc']) {
      expect(hh[k]).toHaveLength(8760);
      for (let h = 0; h < N; h++) { if (!(Number.isFinite(hh[k][h]) && hh[k][h] >= -1e-12)) throw new Error(`${k}[${h}]=${hh[k][h]}`); }
    }
  });
  it(`[seed ${seed}] energy balance every hour within 1e-6 kWh (REQ-ENG-09 AC1)`, () => {
    let worst = 0;
    for (let h = 0; h < N; h++) {
      const lhs = hh.pv_ac_kw[h] + hh.bess_discharge_kw[h] + hh.genset_kw[h] + hh.grid_import_kw[h];
      const rhs = c.load[h] + hh.bess_aux_kw[h] + hh.bess_charge_kw[h] + hh.grid_export_kw[h] + hh.curtail_kw[h];
      worst = Math.max(worst, Math.abs(lhs - rhs));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });
  it(`[seed ${seed}] SOC within [soc_min, soc_max] (REQ-ENG-05 AC2)`, () => {
    if (!c.bat) { expect(max(hh.soc)).toBe(0); return; }
    for (let h = 0; h < N; h++) { expect(hh.soc[h]).toBeGreaterThanOrEqual(0.1 - 1e-9); expect(hh.soc[h]).toBeLessThanOrEqual(1 + 1e-9); }
  });
  it(`[seed ${seed}] never charges and discharges in the same hour; charge/discharge within kW (REQ-ENG-05 AC3)`, () => {
    for (let h = 0; h < N; h++) {
      expect(hh.bess_charge_kw[h] * hh.bess_discharge_kw[h]).toBe(0);
      if (c.bat) { expect(hh.bess_charge_kw[h]).toBeLessThanOrEqual(c.bat.kw + 1e-9); expect(hh.bess_discharge_kw[h]).toBeLessThanOrEqual(c.bat.kw + 1e-9); }
    }
  });
  it(`[seed ${seed}] export cap respected; no export when allow_export is false`, () => {
    const cap = c.dispatch.allow_export ? c.dispatch.export_cap_kw : 0;
    if (cap !== null) for (let h = 0; h < N; h++) expect(hh.grid_export_kw[h]).toBeLessThanOrEqual(cap + 1e-9);
  });
  it(`[seed ${seed}] genset: 0 or in [min, rated]; off in grid-connected hours except test hours (emergency_only, REQ-ENG-07 AC2, REQ-ENG-08 AC1)`, () => {
    for (let h = 0; h < N; h++) {
      const p = hh.genset_kw[h];
      if (!c.gen) { expect(p).toBe(0); continue; }
      if (p > 0) { expect(p).toBeGreaterThanOrEqual(c.gen.p_min_kw - 1e-9); expect(p).toBeLessThanOrEqual(c.gen.rated_kw + 1e-9); expect(c.tests[h]).toBe(1); }
    }
  });
  it(`[seed ${seed}] genset fuel never exceeds the tank; start-of-hour fuel in [0, tank]`, () => {
    if (!c.gen) return;
    for (let h = 0; h < N; h++) { expect(r.fuel_start_gal[h]).toBeGreaterThanOrEqual(-1e-9); expect(r.fuel_start_gal[h]).toBeLessThanOrEqual(c.gen.tank_gal + 1e-9); }
  });
  it(`[seed ${seed}] stored energy at the start of each hour stays in the SOC window`, () => {
    if (!c.bat) return;
    for (let h = 0; h < N; h++) { expect(r.e_start_kwh[h]).toBeGreaterThanOrEqual(c.bat.e_min_kwh - 1e-9); expect(r.e_start_kwh[h]).toBeLessThanOrEqual(c.bat.e_max_kwh + 1e-9); }
  });
  it(`[seed ${seed}] determinism: a second run is identical`, () => {
    const r2 = runCase(c);
    expect(JSON.stringify(Array.from(r2.hourly.grid_import_kw))).toBe(JSON.stringify(Array.from(hh.grid_import_kw)));
    expect(r2.annual).toEqual(r.annual);
    expect(Array.from(r2.target_kw)).toEqual(Array.from(r.target_kw));
  });
});

describe.each(SEEDS)('outage properties, seed %i', (seed) => {
  const c = randomCase(seed);
  const r = runCase(c);
  const args = (over = {}) => ({ pv_ac_kw: c.pv, critical_kw: c.crit, e_start_kwh: r.e_start_kwh, fuel_start_gal: r.fuel_start_gal, battery: c.bat, genset: c.gen, strategy: c.dispatch.islanded_strategy, duration_h: 24, ...over });

  it(`[seed ${seed}] evaluates exactly 8,760 start hours and the curve has 336 monotone non-increasing points (REQ-ENG-11 AC2, REQ-ENG-12 AC1)`, () => {
    const o = simulateOutages(args({ duration_h: 72 }));
    expect(o.starts_evaluated).toBe(8760);
    expect(o.survival_by_duration).toHaveLength(336);
    for (let d = 1; d < 336; d++) expect(o.survival_by_duration[d]).toBeLessThanOrEqual(o.survival_by_duration[d - 1] + 1e-12);
    expect(Math.abs(o.fraction_survived - o.survival_by_duration[71])).toBeLessThanOrEqual(1e-12);
    for (const v of o.survival_by_duration) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
  it(`[seed ${seed}] survival never increases as D increases (REQ-ENG-11 AC3)`, () => {
    let prev = 1;
    for (const D of [6, 24, 72, 168]) { const f = simulateOutages(args({ duration_h: D })).fraction_survived; expect(f).toBeLessThanOrEqual(prev + 1e-12); prev = f; }
  });
  it(`[seed ${seed}] outage run does not mutate its inputs and is deterministic`, () => {
    const before = JSON.stringify(Array.from(r.e_start_kwh.slice(0, 200)));
    const a = simulateOutages(args()); const b = simulateOutages(args());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(Array.from(r.e_start_kwh.slice(0, 200)))).toBe(before);
  });
  it(`[seed ${seed}] a start hour near year end wraps into January (hour 8758 with D=24 reads hours 8758..8759,0..21)`, () => {
    // Make only the wrap hours matter: critical 100 kW in hours 0..21 only; no battery/PV; genset 200 kW with ample fuel.
    const crit = series((h) => (h <= 21 || h >= 8758 ? 100 : 0));
    const g = genset({ rated_kw: 200, tank_gal: 5000 });
    const e = new Float64Array(N); const f = series(() => 5000);
    const o = simulateOutages({ pv_ac_kw: new Float64Array(N), critical_kw: crit, e_start_kwh: e, fuel_start_gal: f, battery: null, genset: g, strategy: 'LF', duration_h: 24 });
    expect(o.starts_evaluated).toBe(8760);
    expect(o.fraction_survived).toBe(1);
    // a tank sized for ~12 h of 100 kW (0.66+6.8 = 7.46 gal/h at 100 kW -> 12 h = 89.5 gal) fails 24 h outages that wrap
    const small = series(() => 60);
    const o2 = simulateOutages({ pv_ac_kw: new Float64Array(N), critical_kw: crit, e_start_kwh: e, fuel_start_gal: small, battery: null, genset: g, strategy: 'LF', duration_h: 24 });
    expect(o2.fraction_survived).toBeLessThan(1);
  });
});

describe('more storage never hurts survival (fixed dispatch rules, no peak shaving, no PV) [REQ-ENG-11 AC3]', () => {
  for (const seed of SEEDS) {
    it(`[seed ${seed}] survival(2 x battery kWh) >= survival(1 x battery kWh) at D = 12, 48`, () => {
      const rnd = mulberry32(seed);
      const load = series((h, hod) => 60 + 40 * Math.sin((hod / 24) * 2 * Math.PI) + range(rnd, 0, 10));
      const crit = series((h) => load[h] * 0.5);
      const tariff = loadSampleSite('bayview-clinic').site.tariff;
      const ri = buildRateIndex({ tariff, calendar: CAL });
      const kwh = range(rnd, 100, 600);
      const surv = (k, D) => {
        const bat = battery({ kwh_usable: k, kwh_nameplate: k, kw: 100, rte_ac: 0.88, soc_min: 0.1 });
        const d = runDispatch({ calendar: CAL, load_kw: load, critical_kw: crit, pv_ac_kw: new Float64Array(N), battery: bat, genset: null, rate_index: ri, tariff,
          dispatch: { peak_shaving: false, allow_export: false, export_cap_kw: 0, islanded_strategy: 'LF' }, test_hours: new Uint8Array(N) });
        return simulateOutages({ pv_ac_kw: new Float64Array(N), critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal, battery: bat, genset: null, strategy: 'LF', duration_h: D }).fraction_survived;
      };
      for (const D of [12, 48]) expect(surv(2 * kwh, D)).toBeGreaterThanOrEqual(surv(kwh, D) - 1e-12);
    });
  }
});

describe('runAnalysis on the three sample sites [REQ-ENG-01, REQ-ENG-14, REQ-DAT-03]', () => {
  const results = {};
  const get = (id) => (results[id] ??= (() => { const s = loadSampleSite(id); return { s, r: runAnalysis(s.site, s.design, s.assumptions) }; })());
  const finite = (o, p = '') => {
    if (typeof o === 'number') { if (!Number.isFinite(o)) throw new Error(`non-finite at ${p}`); return; }
    if (o && typeof o === 'object') for (const k of Object.keys(o)) finite(o[k], `${p}.${k}`);
  };
  for (const { id } of SAMPLE_SITES) {
    describe(id, () => {
      it('ok, all hourly series have 8,760 finite values, no NaN/Infinity/undefined anywhere in the Result', () => {
        const { r } = get(id);
        expect(r.ok).toBe(true);
        for (const [k, v] of Object.entries(r.hourly)) { expect(v, k).toHaveLength(8760); }
        finite(r);
        expect(JSON.stringify(r)).not.toMatch(/undefined|NaN/);
      }, 60000);
      it('energy balance holds in the Result hourly series (1e-6)', () => {
        const { r } = get(id); const h = r.hourly; let worst = 0;
        for (let i = 0; i < N; i++) worst = Math.max(worst, Math.abs(h.pv_ac_kw[i] + h.bess_discharge_kw[i] + h.genset_kw[i] + h.grid_import_kw[i] - (h.load_kw[i] + h.bess_aux_kw[i] + h.bess_charge_kw[i] + h.grid_export_kw[i] + h.curtail_kw[i])));
        expect(worst).toBeLessThanOrEqual(1e-6);
      }, 60000);
      it('SOC within the SOC window; no simultaneous charge/discharge', () => {
        const { r, s } = get(id); const h = r.hourly;
        const socMin = s.design.bess.soc_min.value, socMax = s.design.bess.soc_max.value;
        for (let i = 0; i < N; i++) { expect(h.soc[i]).toBeGreaterThanOrEqual(socMin - 1e-9); expect(h.soc[i]).toBeLessThanOrEqual(socMax + 1e-9); expect(h.bess_charge_kw[i] * h.bess_discharge_kw[i]).toBe(0); }
      }, 60000);
      it('outage: 8,760 starts, 336-point monotone curve equal to fraction_survived at the goal duration', () => {
        const { r } = get(id); const o = r.outage;
        expect(o.starts_evaluated).toBe(8760);
        expect(o.survival_by_duration).toHaveLength(336);
        for (let d = 1; d < 336; d++) expect(o.survival_by_duration[d]).toBeLessThanOrEqual(o.survival_by_duration[d - 1] + 1e-12);
        expect(Math.abs(o.survival_by_duration[o.duration_h - 1] - o.fraction_survived)).toBeLessThanOrEqual(1e-12);
        expect(typeof o.goal.pass).toBe('boolean');
      }, 60000);
      it('provenance: every entry has a source S## | user | quote and a unit (REQ-ENG-15 AC2)', () => {
        const { r } = get(id);
        expect(r.provenance.length).toBeGreaterThan(20);
        for (const p of r.provenance) { expect(p.source, p.key).toMatch(/^(S\d\d|user|quote)$/); expect(p.unit, p.key).toBeTruthy(); }
      }, 60000);
      it('warnings are unique by (code, module, message): no duplicates (regression for the ITC_FEOC_REQUIRED duplicate in the wave-3 report)', () => {
        const { r } = get(id);
        const seen = new Map();
        for (const w of r.warnings) { const k = `${w.module}|${w.code}|${w.message}`; seen.set(k, (seen.get(k) || 0) + 1); }
        const dups = [...seen.entries()].filter(([, n]) => n > 1).map(([k, n]) => `${k} x${n}`);
        expect(dups).toEqual([]);
      }, 60000);
      it('determinism: a second runAnalysis gives byte-identical JSON (SHA-256) and does not mutate its inputs (REQ-ENG-14 AC1)', () => {
        const a = loadSampleSite(id);
        const frozen = JSON.stringify(a);
        const r1 = runAnalysis(a.site, a.design, a.assumptions);
        expect(JSON.stringify(a)).toBe(frozen);
        const b = loadSampleSite(id);
        const r2 = runAnalysis(b.site, b.design, b.assumptions);
        const h = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
        expect(h(r2)).toBe(h(r1));
      }, 60000);
    });
  }
});

describe.each([101, 202, 303])('runAnalysis property: more BESS energy never lowers survival, seed %i (harbor-school)', (seed) => {
  it(`[seed ${seed}] survival(bess x2) >= survival(bess)`, () => {
    const rnd = mulberry32(seed);
    const mk = (k) => { const s = loadSampleSite('harbor-school'); s.design.bess.kw = 200; s.design.bess.kwh_usable = k; s.design.bess.kwh_nameplate = k * 1.1; return s; };
    const k = Math.round(range(rnd, 200, 800));
    const run = (s) => runAnalysis(s.site, s.design, s.assumptions, { include_hourly: false, fast: true });
    const a = run(mk(k)), b = run(mk(2 * k));
    expect(a.ok && b.ok).toBe(true);
    expect(b.outage.fraction_survived).toBeGreaterThanOrEqual(a.outage.fraction_survived - 1e-12);
  }, 60000);
});
