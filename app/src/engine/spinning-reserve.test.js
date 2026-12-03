// REG v3 spinning reserve (V2-15, Hana finding D-07). Owner: dispatch-optimization-engineer (Ingrid).
// Rule (outage.js holdSpinningReserve, shared by simulateOutages and dispatch.islandedStep): in an islanded hour the
// online genset headroom (rated - kW serving load) plus the grid-forming BESS's remaining discharge power must be
// >= r x island demand. If not, an idle genset is committed at minimum load; v4 (placeReserveCommit): that output
// serves load (displacing BESS discharge, then PV), then charges the BESS, rest dumped; if a commit is impossible
// the hour counts as unserved for survival. r = assumptions.genset.spinning_reserve_fraction, default 0.10 (user, V).
// Property tests use mulberry32 with the seed in the test name (ADR 0002 §0.4 rule 2).
import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import { buildCalendar, HOURS_PER_YEAR } from './time.js';
import { runDispatch, islandedStep } from './dispatch.js';
import { makeBatteryParams } from './battery.js';
import { makeGensetParams } from './genset.js';
import { simulateOutages, holdSpinningReserve, placeReserveCommit, SPINNING_RESERVE_MAX } from './outage.js';
import { runAnalysis, resolveSpinningReserve } from './index.js';
import { validateAssumptions, validateDesign, q } from './schema.js';
import { loadSampleSite, SAMPLE_SITES } from '../data/sample-site/index.js';
import { makeDefaultAssumptions, DEFAULT_SPINNING_RESERVE_FRACTION, DEFAULT_LIST } from '../data/defaults.js';

const N = HOURS_PER_YEAR;
const cal = buildCalendar({ year: 2025 });

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randomYear(seed) {
  const r = mulberry32(seed);
  const load = new Float64Array(N), pv = new Float64Array(N), crit = new Float64Array(N);
  const pvScale = 50 + 350 * r();
  for (let h = 0; h < N; h++) {
    const hod = h % 24;
    load[h] = 80 + 120 * (hod >= 7 && hod < 19 ? 1 : 0) * (0.6 + 0.4 * r()) + 40 * r();
    const sun = hod >= 6 && hod <= 18 ? Math.sin((Math.PI * (hod - 6)) / 12) : 0;
    pv[h] = pvScale * sun * (0.3 + 0.7 * r());
    crit[h] = load[h] * (0.3 + 0.2 * r());
  }
  return { load, pv, crit };
}
const bat = (kwh, kw, x = {}) => makeBatteryParams({ kwh_usable: kwh, kwh_nameplate: kwh * 1.1, kw, rte_ac: 0.88, soc_min: 0.1, soc_max: 1, aux_fraction: 0.005, ...x });
const gen = (rated, x = {}) => makeGensetParams({ rated_kw: rated, tank_gal: 500, f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068, min_load_ratio: 0.3, ...x });
const fill = (v) => new Float64Array(N).fill(v);
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const numeric = (x) => ({ hourly: x.hourly, monthly: x.monthly, annual: x.annual, outage: x.outage, yearly: x.yearly, emissions: x.emissions, finance: x.finance });
const withR = (a, r) => ({ ...a, genset: { spinning_reserve_fraction: q(r, 'fraction', 'user') } });

// sha256 of the numeric Result sections (hourly, monthly, annual, outage, yearly, emissions, finance) at r = 0.
// Originally the pre-V2-15 engine; re-pinned in v3.1 (2026-12-03) because finance gained MACRS classes and the
// interconnection line. The non-finance r = 0 identity with v3 is guarded separately by V3_R0_NONFIN below.
const PRE_V215 = {
  'bayview-clinic': 'e5316475766c825b83a88ffb05fc3255507f3bf2343a52b724503b8506023fd2',
  'harbor-school': '09cc3e7a1af083c7da23277c7561a8470ced4b464f553184635cc619f59efb98',
  'riverside-water': '3122530d98b1959b92b287cd3d67c2aacff5bf35bf2fbc4308d1341d4da59737',
  'tampa-outpatient-real': 'b3cb906021385366755a727f66a0f1f445a92b866ddd1345611d78a2754c9bc1',
};

// v4: sha256 of the non-finance sections (hourly, monthly, annual, outage, emissions) at r = 0 computed with the v3
// engine (git HEAD 66f8a89 export). Independent of finance.js, so concurrent finance work cannot mask an engine change.
const V3_R0_NONFIN = {
  'bayview-clinic': 'd346bce4da7132f963a914f8287a91e48a1b1cf31b69105b09e09b23d7db9c83',
  'harbor-school': 'efaf24382d4766d490e9925a7173b739875be90504ac8a56590cea518b679bdb',
  'riverside-water': '8ad9f0a46e3c3130b8c8ebf020ef955552c92353bc0d194e581c1bd240bbbf91',
  'tampa-outpatient-real': '697062fdb8ec43f008990d0e8dafb30039a1c0cd431a47156225bf35f0311360',
};

describe('REG v3 spinning reserve', () => {
  for (const { id } of SAMPLE_SITES) {
    it(`REG v4 r = 0 reproduces the v3 engine bit for bit (hourly, monthly, annual, outage, emissions) [${id}]`, () => {
      const s = loadSampleSite(id);
      const x = runAnalysis(s.site, s.design, withR(s.assumptions, 0));
      expect(sha({ h: x.hourly, m: x.monthly, a: x.annual, o: x.outage, e: x.emissions })).toBe(V3_R0_NONFIN[id]);
    });
  }

  for (const { id } of SAMPLE_SITES) {
    it(`r = 0 reproduces the pre-V2-15 Result bit for bit [${id}]`, () => {
      const s = loadSampleSite(id);
      const r = runAnalysis(s.site, s.design, withR(s.assumptions, 0));
      expect(r.ok).toBe(true);
      expect(r.labels.spinning_reserve_fraction).toBe(0);
      expect(sha(numeric(r))).toBe(PRE_V215[id]);
    });
  }

  // v4: a reserve-only genset now charges the BESS, so survival may RISE with r (expected; brief). Still monotone: N-1
  // survival (no genset, so no commit) and sites without a genset; grid-connected results and money are unaffected.
  it('REG v4 r > 0 never increases N-1 survival; grid-connected results and money unaffected (all 4 samples, r = 0, 0.1, 0.3, 0.5)', () => {
    for (const { id } of SAMPLE_SITES) {
      const s = loadSampleSite(id);
      let prev = null;
      for (const rr of [0, 0.1, 0.3, 0.5]) {
        const x = runAnalysis(s.site, s.design, withR(s.assumptions, rr), { include_hourly: false });
        expect(x.ok, id).toBe(true);
        const o = x.outage;
        if (prev) {
          if (prev.fraction_survived_without_genset !== null) expect(o.fraction_survived_without_genset).toBeLessThanOrEqual(prev.fraction_survived_without_genset);
          if (!s.design.genset || !(s.design.genset.rated_kw > 0)) {
            expect(o.fraction_survived, `${id} r=${rr}`).toBeLessThanOrEqual(prev.fraction_survived);
            for (let d = 0; d < o.survival_by_duration.length; d++) expect(o.survival_by_duration[d]).toBeLessThanOrEqual(prev.survival_by_duration[d]);
          }
          // grid-connected results and money are unaffected
          expect(x.annual).toEqual(prev.annual);
          expect(x.finance.npv_usd).toBe(prev.finance.npv_usd);
        }
        prev = { ...o, annual: x.annual, finance: x.finance };
      }
    }
  });

  // v4: with a battery AND a genset, a commit can store energy, so per-start monotonicity holds only without one of them.
  for (const [seed, strategy, withBat, withGen] of [[303, 'LF', false, true], [304, 'LF', true, false]]) {
    it(`r > 0 never increases survival per start (seed ${seed}, ${strategy}, bat=${withBat}, gen=${withGen})`, () => {
      const { load, pv, crit } = randomYear(seed);
      const b = withBat ? bat(400, 120) : null;
      const g = withGen ? gen(90, { tank_gal: 150 }) : null;
      const d = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, dispatch: {} });
      const args = { pv_ac_kw: pv, critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal, battery: b, genset: g, strategy, duration_h: 48, max_duration_h: 96 };
      let prev = simulateOutages(args);
      expect(simulateOutages({ ...args, spinning_reserve_fraction: 0 }).survived_h_by_start).toEqual(prev.survived_h_by_start);
      for (const rr of [0.1, 0.25, 0.5]) {
        const o = simulateOutages({ ...args, spinning_reserve_fraction: rr });
        for (let s = 0; s < N; s++) if (o.survived_h_by_start[s] > prev.survived_h_by_start[s]) throw new Error(`start ${s} r=${rr}`);
        expect(o.fraction_survived).toBeLessThanOrEqual(prev.fraction_survived);
        prev = o;
      }
    });
  }

  for (const [seed, strategy, rr] of [[321, 'LF', 0.1], [322, 'CC', 0.3], [323, 'LF', 0.5]]) {
    it(`REG v4 every islanded hour: energy balance closes, the BESS ends >= the v3 (dumped) state, fuel = v3 rule (seed ${seed}, ${strategy}, r = ${rr})`, () => {
      const rnd = mulberry32(seed);
      const b = bat(300, 100);
      const g = gen(80, { tank_gal: 50 });
      let commits = 0, displaced = 0, charged = 0;
      for (let i = 0; i < 20000; i++) {
        const crit = 120 * rnd();
        const pvk = rnd() < 0.4 ? 0 : 200 * rnd();
        const st = { e_kwh: b.e_min_kwh + (b.e_max_kwh - b.e_min_kwh) * rnd() ** 2, fuel_gal: rnd() < 0.05 ? 0.5 : 50 * rnd() };
        const ctx = { battery: b, genset: g, strategy };
        const x = islandedStep(st, { pv_kw: pvk, critical_kw: crit }, { ...ctx, spinning_reserve_fraction: rr });
        const z = islandedStep(st, { pv_kw: pvk, critical_kw: crit }, ctx); // r = 0: same normal dispatch = v3 state on commit
        const f = x.flows;
        const supply = pvk + f.bess_discharge_kw + f.genset_kw;
        const use = crit - x.unserved_kw + f.bess_aux_kw + f.bess_charge_kw + f.curtail_kw;
        if (Math.abs(supply - use) > 1e-9) throw new Error(`balance i=${i}`);
        if (f.bess_charge_kw > 0 && f.bess_discharge_kw > 0) throw new Error(`charge and discharge i=${i}`);
        if (f.pv_used_kw < -1e-12 || f.pv_used_kw > pvk + 1e-12 || f.curtail_kw < -1e-12) throw new Error(`pv i=${i}`);
        if (x.state_next.e_kwh < b.e_min_kwh - 1e-9 || x.state_next.e_kwh > b.e_max_kwh + 1e-9) throw new Error(`soc i=${i}`);
        expect(x.unserved_kw).toBe(z.unserved_kw);
        const commit = f.genset_kw - z.flows.genset_kw;
        if (commit > 0) {
          commits++;
          expect(z.flows.genset_kw).toBe(0);
          expect(commit).toBe(g.p_min_kw);
          const fuel = st.fuel_gal - x.state_next.fuel_gal;
          expect(fuel).toBeCloseTo(0.0066 * 80 + 0.068 * g.p_min_kw, 12); // min-load fuel, unchanged from v3
          if (x.state_next.e_kwh < z.state_next.e_kwh - 1e-9) throw new Error(`v4 BESS below v3 i=${i}`);
          if (z.flows.bess_discharge_kw > f.bess_discharge_kw) displaced++;
          if (f.bess_charge_kw > z.flows.bess_charge_kw) charged++;
          expect(x.reserve_held).toBe(true);
          // the reserve is still held on the re-dispatched hour: hG + hB >= R
          const hB = Math.max(0, Math.min(b.kw - f.bess_discharge_kw, (x.state_next.e_kwh - b.e_min_kwh) * b.eta_d));
          const genLoad = (crit + f.bess_aux_kw) - f.pv_used_kw - f.bess_discharge_kw;
          expect(g.rated_kw - genLoad + hB).toBeGreaterThanOrEqual(rr * (crit + f.bess_aux_kw) - 1e-9);
        } else {
          expect(x.state_next).toEqual(z.state_next);
        }
      }
      expect(commits).toBeGreaterThan(50);
      expect(displaced).toBeGreaterThan(0);
      expect(charged).toBeGreaterThan(0);
    });
  }

  for (const [seed, strategy, withBat, withGen, rr] of [[311, 'LF', true, true, 0.1], [312, 'CC', true, true, 0.2], [313, 'LF', false, true, 0.1], [314, 'LF', true, false, 0.1], [315, 'LF', true, true, 0.5]]) {
    it(`islandedStep and simulateOutages agree start by start with r = ${rr} (seed ${seed}, ${strategy}, bat=${withBat}, gen=${withGen})`, () => {
      const { load, pv, crit } = randomYear(seed);
      const b = withBat ? bat(400, 120) : null;
      const g = withGen ? gen(90, { tank_gal: 120 }) : null;
      const d = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, dispatch: {} });
      const D = 48;
      const o = simulateOutages({ pv_ac_kw: pv, critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal,
        battery: b, genset: g, strategy, duration_h: D, max_duration_h: D, spinning_reserve_fraction: rr });
      let fuelSum = 0;
      for (let s = 0; s < N; s++) {
        let st = { e_kwh: b ? d.e_start_kwh[s] : 0, fuel_gal: g ? d.fuel_start_gal[s] : 0 };
        const f0 = st.fuel_gal;
        let k = 0, failed = false;
        for (; k < D; k++) {
          const idx = (s + k) % N;
          const x = islandedStep(st, { pv_kw: pv[idx], critical_kw: crit[idx] }, { battery: b, genset: g, strategy, spinning_reserve_fraction: rr });
          const f = x.flows;
          const supply = f.pv_used_kw + f.bess_discharge_kw + f.genset_kw + (pv[idx] - f.pv_used_kw);
          const use = crit[idx] - x.unserved_kw + f.bess_aux_kw + f.bess_charge_kw + f.curtail_kw;
          if (Math.abs(supply - use) > 1e-9) throw new Error(`balance s=${s} k=${k}`);
          st = x.state_next;
          if (!failed && (x.unserved_kw > 1e-9 || !x.reserve_held)) { failed = true; break; }
        }
        if (k !== o.survived_h_by_start[s]) throw new Error(`start ${s}: islandedStep ${k} vs outage ${o.survived_h_by_start[s]}`);
        if (!failed) fuelSum += f0 - st.fuel_gal;
      }
      // fuel mean over starts equals when every start survives (fuel is then counted over the full D hours in both)
      if (o.fraction_survived === 1) expect(Math.abs(fuelSum / N - o.fuel_used_gal_mean)).toBeLessThan(1e-6);
    });
  }

  describe('hand-built islanded hours (r = 0.2): islandedStep and simulateOutages agree with the hand calculation', () => {
    // BESS 100 kWh usable, 50 kW, RTE 1 (eta 1), soc_min 0.1 -> e_min 10 kWh, aux 0. Genset 60 kW, p_min 18 kW,
    // fuel F = 0.0066*60 + 0.068*P gal/h -> 1.62 gal at 18 kW. Tank 100 gal.
    const B = makeBatteryParams({ kwh_usable: 100, kwh_nameplate: 100, kw: 50, rte_ac: 1, soc_min: 0.1, soc_max: 1, aux_fraction: 0 });
    const G = makeGensetParams({ rated_kw: 60, tank_gal: 100, f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068, min_load_ratio: 0.3 });
    const R = 0.2;
    const cases = [
      // name, pv, crit, e0, genset?, expect: held, commit kW (genset_kw), fuel used, e_next, unserved
      //   [+ v4 flows: pv_used, dis(charge), chg, curt]
      ['A battery holds it: dis 30, hB = min(50-30, 50-10) = 20 >= 6', 0, 30, 80, true, { held: true, gen: 0, fuel: 0, e: 50, uns: 0 }],
      // v4 B: commit 18 displaces 18 of the 45 kW discharge -> BESS discharges 27: e = 80 - 27 = 53 (v3 dumped: 35).
      //   Reserve after: hG = 60 - 18 = 42, hB = min(50 - 27, 53 - 10) = 23; 65 >= 9.
      ['B battery short on power: dis 45, hB = 5 < 9 -> genset committed at 18 kW, REG v4 displaces BESS discharge', 0, 45, 80, true, { held: true, gen: 18, fuel: 0.0066 * 60 + 0.068 * 18, e: 53, uns: 0, pv: 0, dis: 27, chg: 0, curt: 0 }],
      ['B without a genset: reserve short, hour fails although all load is served', 0, 45, 80, false, { held: false, gen: 0, fuel: 0, e: 35, uns: 0 }],
      ['C genset loaded 56/60, battery empty: hG = 4 < 11.6 -> fails, load served', 0, 58, 12, true, { held: false, gen: 56, fuel: 0.0066 * 60 + 0.068 * 56, e: 10, uns: 0 }],
      // v4 D: no discharge to displace; M = 60 - 0 + 0 - 4 = 56 -> 18 kW displaces PV (PV to load 20 -> 2); PV surplus
      //   20.5 - 2 = 18.5 charges the BESS from e0 = 10: e = 28.5 (v3: 10.5). Nothing curtailed.
      ['D PV surplus 0.5 kW, battery at e_min: hB = 0.5 < 4 -> commit 18 kW, REG v4 displaces PV, PV charges the BESS', 20.5, 20, 10, true, { held: true, gen: 18, fuel: 0.0066 * 60 + 0.068 * 18, e: 28.5, uns: 0, pv: 2, dis: 0, chg: 18.5, curt: 0 }],
      // v4 E: dis 5 empties the BESS (e 15 -> 10), hB = 0 < R = 1 -> commit 18: 5 displaces all discharge (e back to 15),
      //   remaining 13 charges the BESS: e = 28. Nothing dumped.
      ['E REG v4 commit displaces all discharge and charges the BESS with the remaining 13 kW', 0, 5, 15, true, { held: true, gen: 18, fuel: 0.0066 * 60 + 0.068 * 18, e: 28, uns: 0, pv: 0, dis: 0, chg: 13, curt: 0 }],
    ];
    for (const [name, pvk, ck, e0, withG, ex] of cases) {
      it(name, () => {
        const g = withG ? G : null;
        const x = islandedStep({ e_kwh: e0, fuel_gal: 100 }, { pv_kw: pvk, critical_kw: ck }, { battery: B, genset: g, strategy: 'LF', spinning_reserve_fraction: R });
        expect(x.reserve_held).toBe(ex.held);
        expect(x.reserve_kw).toBeCloseTo(R * ck, 12);
        expect(x.flows.genset_kw).toBeCloseTo(ex.gen, 12);
        expect(100 - x.state_next.fuel_gal).toBeCloseTo(ex.fuel, 12);
        expect(x.state_next.e_kwh).toBeCloseTo(ex.e, 12);
        expect(x.unserved_kw).toBeCloseTo(ex.uns, 12);
        if ('pv' in ex) {
          expect(x.flows.pv_used_kw).toBeCloseTo(ex.pv, 12);
          expect(x.flows.bess_discharge_kw).toBeCloseTo(ex.dis, 12);
          expect(x.flows.bess_charge_kw).toBeCloseTo(ex.chg, 12);
          expect(x.flows.curtail_kw).toBeCloseTo(ex.curt, 12);
        }
        const o = simulateOutages({ pv_ac_kw: fill(pvk), critical_kw: fill(ck), e_start_kwh: fill(e0), fuel_start_gal: fill(100),
          battery: B, genset: g, strategy: 'LF', duration_h: 1, max_duration_h: 1, spinning_reserve_fraction: R });
        expect(o.fraction_survived).toBe(ex.held && ex.uns === 0 ? 1 : 0);
        expect(o.unserved_critical_hours_mean).toBe(ex.held ? 0 : 1); // reserve-short hours count as failed hours
        expect(o.unserved_critical_kwh_mean).toBe(0); // ... but add no unserved energy
        expect(o.fuel_used_gal_mean).toBeCloseTo(ex.fuel, 12);
        // r = 0 on the same hour: always survives (load fully served), no commitment
        const z = islandedStep({ e_kwh: e0, fuel_gal: 100 }, { pv_kw: pvk, critical_kw: ck }, { battery: B, genset: g, strategy: 'LF' });
        expect(z.reserve_held).toBe(true);
        expect(z.flows.genset_kw).toBeCloseTo(name.startsWith('C') ? 56 : 0, 12);
      });
    }
    it('REG v4 small genset: the reserve margin caps PV displacement; the rest of the min-load output is dumped', () => {
      // No BESS. Genset 10 kW, p_min 3. PV 100, crit 50, r = 0.2 -> R = 10 = rated: commit 3; M = 10 - 0 + 0 - 10 = 0, so
      // PV keeps serving all 50 kW, the 3 kW is dumped, PV surplus 50 curtailed: curtail 53. With rated 20 (p_min 6):
      // M = 20 - 10 = 10 -> all 6 kW displace PV (PV to load 44), curtail = 56 PV, dumped 0.
      for (const [rated, pvUsed, curt] of [[10, 50, 53], [20, 44, 56]]) {
        const g = makeGensetParams({ rated_kw: rated, tank_gal: 100, f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068, min_load_ratio: 0.3 });
        const x = islandedStep({ e_kwh: 0, fuel_gal: 100 }, { pv_kw: 100, critical_kw: 50 }, { battery: null, genset: g, strategy: 'LF', spinning_reserve_fraction: 0.2 });
        expect(x.reserve_held).toBe(true);
        expect(x.flows.genset_kw).toBeCloseTo(0.3 * rated, 12);
        expect(x.flows.pv_used_kw).toBeCloseTo(pvUsed, 12);
        expect(x.flows.curtail_kw).toBeCloseTo(curt, 12);
        const pl = placeReserveCommit(0.3 * rated, 0.2, 50, 100, 50, 0, 0, null, false, g);
        expect(pl.dump_kw).toBeCloseTo(rated === 10 ? 3 : 0, 12);
        expect(pl.gen_load_kw + pl.dump_kw).toBeCloseTo(0.3 * rated, 12);
      }
    });
    it('holdSpinningReserve does not burn fuel when even a committed genset could not hold the reserve', () => {
      const h = holdSpinningReserve(0.5, 200, B, true, 10, 50, G, true, 0, 0, 100); // R = 100 > rated 60 + hB 0
      expect(h).toEqual({ held: false, commit_kw: 0, fuel_used_gal: 0, fuel_gal_next: 100 });
    });
  });

  it('absent assumption gives the default (0.10, user, V); explicit 0.10 is identical; legacy design field is the fallback', () => {
    expect(DEFAULT_SPINNING_RESERVE_FRACTION).toBe(0.1);
    const row = DEFAULT_LIST.find((e) => e.key === 'assumptions.genset.spinning_reserve_fraction');
    expect(row).toMatchObject({ value: 0.1, unit: 'fraction', source: 'user', status: null });
    expect(makeDefaultAssumptions().genset.spinning_reserve_fraction.value).toBe(0.1);
    const s = loadSampleSite('harbor-school');
    const a = { ...s.assumptions };
    delete a.genset;
    expect(validateAssumptions(a)).toEqual({ ok: true });
    const r1 = runAnalysis(s.site, s.design, a, { include_hourly: false });
    const r2 = runAnalysis(s.site, s.design, withR(s.assumptions, 0.1), { include_hourly: false });
    expect(r1.labels.spinning_reserve_fraction).toBe(0.1);
    expect(sha(numeric(r1))).toBe(sha(numeric(r2)));
    expect(r1.provenance.find((p) => p.key === 'assumptions.genset.spinning_reserve_fraction')).toMatchObject({ value: 0.1, source: 'user' });
    // legacy design.genset.spinning_reserve_fraction is used only when the assumption is absent
    expect(resolveSpinningReserve({ genset: { spinning_reserve_fraction: 0.2 } }, {})).toEqual({ value: 0.2, from: 'design' });
    expect(resolveSpinningReserve({ genset: { spinning_reserve_fraction: 0.2 } }, { genset: { spinning_reserve_fraction: 0 } })).toEqual({ value: 0, from: 'assumptions' });
    expect(resolveSpinningReserve({ genset: {} }, {})).toEqual({ value: 0.1, from: 'default' });
    // module-level defaults stay 0 (no reserve) for direct callers
    const x = islandedStep({ e_kwh: 0, fuel_gal: 0 }, { pv_kw: 0, critical_kw: 10 }, { battery: null, genset: gen(50), strategy: 'LF' });
    expect(x.reserve_kw).toBe(0);
  });

  it('bounds are enforced: [0, 0.5] in validation (assumption and legacy design field) and in the engine modules', () => {
    expect(SPINNING_RESERVE_MAX).toBe(0.5);
    const a = makeDefaultAssumptions();
    for (const v of [0, 0.25, 0.5]) expect(validateAssumptions(withR(a, v)).ok, String(v)).toBe(true);
    for (const v of [-0.01, 0.51, 1]) {
      const res = validateAssumptions(withR(a, v));
      expect(res.ok, String(v)).toBe(false);
      expect(res.errors.some((e) => e.path.startsWith('assumptions.genset.spinning_reserve_fraction'))).toBe(true);
    }
    expect(validateAssumptions({ ...a, genset: { spinning_reserve_fraction: 0.1 } }).ok).toBe(false); // bare number, not a Quantity
    expect(validateAssumptions({ ...a, genset: { spinning_reserve_fraction: q(10, 'fraction', 'user') } }).ok).toBe(false); // percent
    expect(validateAssumptions({ ...a, genset: 5 }).ok).toBe(false);
    const s = loadSampleSite('bayview-clinic');
    const d = JSON.parse(JSON.stringify(s.design));
    d.genset.spinning_reserve_fraction = q(0.6, 'fraction', 'user');
    expect(validateDesign(d, s.site, s.assumptions).ok).toBe(false);
    d.genset.spinning_reserve_fraction = q(0.1, 'fraction', 'user');
    expect(validateDesign(d, s.site, s.assumptions).ok).toBe(true);
    const args = { pv_ac_kw: fill(0), critical_kw: fill(10), e_start_kwh: fill(0), fuel_start_gal: fill(100), battery: null, genset: gen(50), strategy: 'LF', duration_h: 1, max_duration_h: 1 };
    for (const v of [-0.1, 0.6, NaN, '0.1']) {
      expect(() => simulateOutages({ ...args, spinning_reserve_fraction: v })).toThrow();
      expect(() => islandedStep({ e_kwh: 0, fuel_gal: 100 }, { pv_kw: 0, critical_kw: 10 }, { genset: gen(50), spinning_reserve_fraction: v })).toThrow();
    }
  });

  it('grid-connected dispatch is unaffected by r (annual flows and money identical)', () => {
    const s = loadSampleSite('riverside-water');
    const r0 = runAnalysis(s.site, s.design, withR(s.assumptions, 0), { include_hourly: true });
    const r5 = runAnalysis(s.site, s.design, withR(s.assumptions, 0.5), { include_hourly: true });
    expect(r5.hourly).toEqual(r0.hourly);
    expect(r5.annual).toEqual(r0.annual);
    expect(r5.finance).toEqual(r0.finance);
    expect(r5.labels.spinning_reserve_fraction).toBe(0.5);
  });
});
