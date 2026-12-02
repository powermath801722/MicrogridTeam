// dispatch.test.js: invariants of the grid-connected dispatch and the islanded hour (owner: dispatch-optimization-engineer).
// Property tests use mulberry32 with the seed in the test name (ADR 0002 §0.4 rule 2).
import { describe, it, expect } from 'vitest';
import { buildCalendar, HOURS_PER_YEAR } from './time.js';
import { runDispatch, findPeakTargets, gridStep, islandedStep, makeGridCtx, BALANCE_TOL_KWH } from './dispatch.js';
import { makeBatteryParams, batteryStep } from './battery.js';
import { makeGensetParams, testSchedule } from './genset.js';
import { buildRateIndex } from './tariff.js';
import { simulateOutages } from './outage.js';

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

const TARIFF = {
  schema_version: 'tariff/1', name: 'test TOU', illustrative: true, currency: 'USD', fixed_monthly: 85,
  energy_periods: [
    { id: 'on_peak', rate_kwh: 0.165, months: [4, 5, 6, 7, 8, 9, 10], weekdays_only: true, hours: [12, 13, 14, 15, 16, 17, 18, 19, 20] },
    { id: 'on_peak_winter', rate_kwh: 0.15, months: [1, 2, 3, 11, 12], weekdays_only: true, hours: [6, 7, 8, 9, 18, 19, 20, 21] },
    { id: 'off_peak', rate_kwh: 0.082, default: true },
  ],
  demand: { facility_rate_kw: 9.5, on_peak_rate_kw: 7.25, on_peak_period_ids: ['on_peak', 'on_peak_winter'], ratchet: null },
  export: { mode: 'net_billing', rate_kwh: 0.045 }, escalation_pct_yr: 2.5, time_basis: 'local standard time, hour-beginning',
};
const RI = buildRateIndex({ tariff: TARIFF, calendar: cal });
const FLAT_RI = { period_ids: ['flat'], period_of_hour: new Uint8Array(N), energy_rate_usd_per_kwh: new Float64Array(N).fill(0.1), on_peak_mask: new Uint8Array(N) };

function bat(kwh, kw, extra = {}) {
  return makeBatteryParams({ kwh_usable: kwh, kwh_nameplate: kwh * 1.1, kw, rte_ac: 0.88, soc_min: 0.1, soc_max: 1, aux_fraction: 0.005, ...extra });
}
function gen(rated, extra = {}) {
  return makeGensetParams({ rated_kw: rated, tank_gal: 500, f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068, min_load_ratio: 0.3, ...extra });
}

function randomYear(seed) {
  const r = mulberry32(seed);
  const load = new Float64Array(N);
  const pv = new Float64Array(N);
  const crit = new Float64Array(N);
  const pvScale = 50 + 350 * r();
  for (let h = 0; h < N; h++) {
    const hod = h % 24;
    load[h] = 80 + 120 * (hod >= 7 && hod < 19 ? 1 : 0) * (0.6 + 0.4 * r()) + 40 * r();
    const sun = hod >= 6 && hod <= 18 ? Math.sin((Math.PI * (hod - 6)) / 12) : 0;
    pv[h] = pvScale * sun * (0.3 + 0.7 * r());
    crit[h] = load[h] * (0.3 + 0.2 * r());
  }
  return { load, pv, crit, r };
}

function checkInvariants(res, { battery, genset, exportCap = Infinity, test_hours = null, load }) {
  const H = res.hourly;
  for (let h = 0; h < N; h++) {
    const lhs = H.pv_ac_kw[h] + H.bess_discharge_kw[h] + H.genset_kw[h] + H.grid_import_kw[h];
    const rhs = load[h] + H.bess_aux_kw[h] + H.bess_charge_kw[h] + H.grid_export_kw[h] + H.curtail_kw[h];
    if (Math.abs(lhs - rhs) > BALANCE_TOL_KWH) throw new Error(`balance at ${h}: ${lhs} vs ${rhs}`);
    for (const k of ['pv_used_kw', 'bess_charge_kw', 'bess_discharge_kw', 'genset_kw', 'grid_import_kw', 'grid_export_kw', 'curtail_kw']) {
      if (!(H[k][h] >= 0)) throw new Error(`negative ${k} at ${h}: ${H[k][h]}`);
    }
    if (H.bess_charge_kw[h] > 0 && H.bess_discharge_kw[h] > 0) throw new Error(`simultaneous charge/discharge at ${h}`);
    if (H.grid_export_kw[h] > exportCap + 1e-12) throw new Error(`export cap at ${h}`);
    if (battery && battery.present) {
      const e = res.e_start_kwh[h];
      if (e < battery.e_min_kwh - 1e-9 || e > battery.e_max_kwh + 1e-9) throw new Error(`SOC bound at ${h}: ${e}`);
      if (H.bess_charge_kw[h] > battery.kw + 1e-9 || H.bess_discharge_kw[h] > battery.kw + 1e-9) throw new Error(`power limit at ${h}`);
      // grid-connected discharge never goes below the resilience floor
      if (h + 1 < N && res.e_start_kwh[h + 1] < battery.e_floor_kwh - 1e-9) throw new Error(`floor at ${h}`);
    } else if (H.bess_charge_kw[h] > 0 || H.bess_discharge_kw[h] > 0) throw new Error(`battery flow without battery at ${h}`);
    if (H.genset_kw[h] > 0) {
      if (!genset) throw new Error(`genset without genset at ${h}`);
      if (H.genset_kw[h] < genset.p_min_kw - 1e-9 || H.genset_kw[h] > genset.rated_kw + 1e-9) throw new Error(`genset min/rated at ${h}`);
      if (!genset.economic_allowed && !(test_hours && test_hours[h])) throw new Error(`emergency-only genset ran at non-test hour ${h}`);
    }
  }
}

function monthlyPeaks(imp) {
  const out = [];
  for (let m = 0; m < 12; m++) {
    let p = 0;
    for (let h = cal.month_start_hour[m]; h < cal.month_start_hour[m + 1]; h++) if (imp[h] > p) p = imp[h];
    out.push(p);
  }
  return out;
}

describe('hand-calculated 24-hour case (January day 1, rest of year idle)', () => {
  // Battery 100 kWh usable, 50 kW, RTE 0.81 (eta 0.9 each way), SOC 0..1, no aux, starts full.
  // Load 20 kW, except 100 kW at hours 17 and 18. No PV. Flat tariff (no on-peak, every hour cheapest).
  // Energy-bound target: 2·(100 − T)/0.9 = 100 kWh  =>  T = 55 kW (power bound 100 − 50 = 50 kW is looser).
  const b = makeBatteryParams({ kwh_usable: 100, kwh_nameplate: 100, kw: 50, rte_ac: 0.81, soc_min: 0, soc_max: 1, aux_fraction: 0 });
  const load = new Float64Array(N);
  for (let h = 0; h < 24; h++) load[h] = h === 17 || h === 18 ? 100 : 20;
  const pv = new Float64Array(N);
  const res = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, rate_index: FLAT_RI, tariff: TARIFF,
    dispatch: { peak_shaving: true, allow_export: true, export_cap_kw: null } });
  const H = res.hourly;
  it('January target T = 55 kW and the peak import equals it', () => {
    expect(res.target_kw[0]).toBeCloseTo(55, 5);
    expect(Math.max(...monthlyPeaks(H.grid_import_kw).slice(0, 1))).toBeCloseTo(55, 5);
  });
  it('hours 0-16 import 20 kW with a full idle battery', () => {
    for (let h = 0; h < 17; h++) { expect(H.grid_import_kw[h]).toBe(20); expect(H.bess_discharge_kw[h]).toBe(0); }
  });
  it('hours 17-18 discharge 45 kW each and empty the battery', () => {
    expect(H.bess_discharge_kw[17]).toBeCloseTo(45, 5);
    expect(H.bess_discharge_kw[18]).toBeCloseTo(45, 5);
    expect(res.e_start_kwh[18]).toBeCloseTo(50, 4);
    expect(res.e_start_kwh[19]).toBeCloseTo(0, 4);
  });
  it('hours 19-22 recharge from the grid capped at T (35, 35, 35, 6.111 kW)', () => {
    for (const h of [19, 20, 21]) { expect(H.bess_charge_kw[h]).toBeCloseTo(35, 5); expect(H.grid_import_kw[h]).toBeCloseTo(55, 5); }
    expect(H.bess_charge_kw[22]).toBeCloseTo(5.5 / 0.9, 4);
    expect(H.grid_import_kw[23]).toBe(20);
    expect(res.e_start_kwh[23]).toBeCloseTo(100, 9);
  });
  it('day totals: import 661.111 kWh, discharge 90 kWh, charge 111.111 kWh', () => {
    expect(res.annual.import_kwh).toBeCloseTo(340 + 110 + 165 + 20 + 5.5 / 0.9 + 20, 4);
    expect(res.annual.bess_discharge_kwh).toBeCloseTo(90, 5);
    expect(res.annual.bess_charge_kwh).toBeCloseTo(100 / 0.9, 4);
    checkInvariants(res, { battery: b, genset: null, load });
  });
  it('findPeakTargets gives the same January target', () => {
    const net = new Float64Array(N);
    for (let h = 0; h < N; h++) net[h] = load[h] - pv[h];
    expect(findPeakTargets({ calendar: cal, net_load_kw: net, battery: b, rate_index: FLAT_RI, tariff: TARIFF }).target_kw[0]).toBeCloseTo(55, 5);
  });
});

describe('export cap and curtailment (REQ-ENG-09 AC2)', () => {
  const load = new Float64Array(N).fill(20);
  const pv = new Float64Array(N);
  pv[12] = 30;
  it('cap 5 kW: export 5, curtail 5; cap 0: export 0, curtail 10 and reported', () => {
    const a = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, rate_index: RI, tariff: TARIFF, dispatch: { export_cap_kw: 5 } });
    expect(a.hourly.grid_export_kw[12]).toBe(5);
    expect(a.hourly.curtail_kw[12]).toBe(5);
    const z = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, rate_index: RI, tariff: TARIFF, dispatch: { export_cap_kw: 0 } });
    expect(z.annual.export_kwh).toBe(0);
    expect(z.annual.curtailed_kwh).toBe(10);
    expect(z.warnings.map((w) => w.code)).toContain('EXPORT_CURTAILED');
  });
  it("tariff export mode 'none' means no export", () => {
    const t = { ...TARIFF, export: { mode: 'none', rate_kwh: 0 } };
    const z = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, rate_index: RI, tariff: t, dispatch: {} });
    expect(z.annual.export_kwh).toBe(0);
  });
});

describe('property tests on random years', () => {
  for (const seed of [11, 12, 13, 14]) {
    it(`energy balance, non-negative flows, SOC bounds, no simultaneous charge/discharge, export cap (seed ${seed})`, () => {
      const { load, pv, r } = randomYear(seed);
      const b = bat(200 + 1500 * r(), 50 + 300 * r(), { resilience_soc_floor: r() < 0.5 ? 0.3 : null });
      const g = gen(150);
      const th = testSchedule({ calendar: cal, test_hours_per_yr: 52 });
      const cap = r() < 0.5 ? 25 * r() : null;
      const res = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, rate_index: RI, tariff: TARIFF,
        dispatch: { peak_shaving: true, allow_export: true, export_cap_kw: cap }, test_hours: th });
      checkInvariants(res, { battery: b, genset: g, exportCap: cap === null ? Infinity : cap, test_hours: th, load });
      expect(res.annual.test_hours).toBe(52);
      for (let m = 0; m < 12; m++) expect(Math.max(...monthlyPeaks(res.hourly.grid_import_kw))).toBeLessThanOrEqual(Math.max(...res.target_kw) + 1e-6);
    });
  }

  it('genset economic dispatch only with the permit flag, always within [p_min, rated] (seed 21)', () => {
    const { load, pv } = randomYear(21);
    const b = bat(300, 100);
    const g = gen(120, { dispatch_mode: 'economic', permit_non_emergency_tier4: true });
    const res = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, rate_index: RI, tariff: TARIFF, dispatch: {} });
    checkInvariants(res, { battery: b, genset: g, load });
    const ge = gen(120);
    const res2 = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: ge, rate_index: RI, tariff: TARIFF, dispatch: {} });
    expect(res2.annual.genset_kwh).toBe(0); // no test schedule, emergency-only: never runs grid-connected (REQ-ENG-08 AC1)
  });

  it('determinism: byte-identical output on repeat runs (seed 31)', () => {
    const { load, pv } = randomYear(31);
    const args = { calendar: cal, load_kw: load, pv_ac_kw: pv, battery: bat(800, 200), genset: gen(150), rate_index: RI, tariff: TARIFF,
      dispatch: {}, test_hours: testSchedule({ calendar: cal, test_hours_per_yr: 52 }) };
    const ser = (r) => JSON.stringify(r, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
    expect(ser(runDispatch(args))).toBe(ser(runDispatch(args)));
  });

  for (const seed of [41, 42, 43]) {
    it(`a larger battery (more kWh, same kW) never raises any monthly peak (seed ${seed})`, () => {
      const { load, pv, r } = randomYear(seed);
      const kw = 80 + 200 * r();
      let prev = null;
      for (const kwh of [100, 300, 600, 1000, 1600]) {
        const res = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: bat(kwh, kw, { aux_fraction: 0 }), rate_index: RI, tariff: TARIFF, dispatch: {} });
        const pk = monthlyPeaks(res.hourly.grid_import_kw);
        if (prev) for (let m = 0; m < 12; m++) expect(pk[m]).toBeLessThanOrEqual(prev[m] + 1e-5);
        prev = pk;
      }
    });
  }

  for (const seed of [51, 52]) {
    it(`more BESS (kWh, same kW) never reduces outage survival (seed ${seed})`, () => {
      const { load, pv, crit, r } = randomYear(seed);
      const kw = 60 + 100 * r();
      let prev = -1;
      for (const kwh of [100, 400, 900, 1500]) {
        const b = bat(kwh, kw, { aux_fraction: 0 });
        const d = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, rate_index: RI, tariff: TARIFF, dispatch: {} });
        const o = simulateOutages({ pv_ac_kw: pv, critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal,
          battery: b, genset: null, strategy: 'LF', duration_h: 24, max_duration_h: 24 });
        expect(o.fraction_survived).toBeGreaterThanOrEqual(prev);
        prev = o.fraction_survived;
      }
    });
  }
});

describe('one code path: cross-checks with battery.js and outage.js', () => {
  it('stored-energy trajectory is bit-identical to battery.js batteryStep (seed 61)', () => {
    const { load, pv } = randomYear(61);
    const b = bat(700, 180, { resilience_soc_floor: 0.25 });
    const res = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, rate_index: RI, tariff: TARIFF, dispatch: {} });
    for (let h = 0; h < N - 1; h++) {
      const ch = res.hourly.bess_charge_kw[h], dis = res.hourly.bess_discharge_kw[h];
      const req = dis > 0 ? dis : ch > 0 ? -ch : 0;
      const s = batteryStep(b, res.e_start_kwh[h], req);
      expect(s.e_kwh_next).toBe(res.e_start_kwh[h + 1]);
      expect(s.discharge_kw).toBe(dis);
      expect(s.charge_kw).toBe(ch);
    }
  });

  it('gridStep reproduces runDispatch hour by hour (seed 62)', () => {
    const { load, pv } = randomYear(62);
    const b = bat(500, 150);
    const args = { calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, rate_index: RI, tariff: TARIFF, dispatch: {} };
    const res = runDispatch(args);
    const ctx = makeGridCtx(args);
    // hours with no on-peak flag need no same-day reserve
    for (let h = 0; h < 744; h++) {
      if (RI.on_peak_mask[h]) continue;
      const s = gridStep({ e_kwh: res.e_start_kwh[h], fuel_gal: 0 }, { h, target_kw: res.target_kw[0] }, ctx);
      expect(s.flows.grid_import_kw).toBe(res.hourly.grid_import_kw[h]);
      expect(s.state_next.e_kwh).toBe(res.e_start_kwh[h + 1]);
    }
  });

  for (const [seed, strategy, withBat, withGen] of [[71, 'LF', true, true], [72, 'CC', true, true], [73, 'LF', false, true], [74, 'LF', true, false], [75, 'LF', false, false]]) {
    it(`islandedStep matches outage.js simulateOutages exactly (seed ${seed}, ${strategy}, bat=${withBat}, gen=${withGen})`, () => {
      const { load, pv, crit } = randomYear(seed);
      const b = withBat ? bat(400, 120) : null;
      const g = withGen ? gen(90, { tank_gal: 120 }) : null;
      const d = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, rate_index: RI, tariff: TARIFF, dispatch: {} });
      const D = 48;
      const o = simulateOutages({ pv_ac_kw: pv, critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal,
        battery: b, genset: g, strategy, duration_h: D, max_duration_h: D });
      const survived = new Int32Array(N);
      for (let s = 0; s < N; s += 1) {
        let st = { e_kwh: b ? d.e_start_kwh[s] : 0, fuel_gal: g ? d.fuel_start_gal[s] : 0 };
        let k = 0;
        for (; k < D; k++) {
          const idx = (s + k) % N;
          const r = islandedStep(st, { pv_kw: pv[idx], critical_kw: crit[idx] }, { battery: b, genset: g, strategy });
          st = r.state_next;
          if (r.unserved_kw > 1e-9) break;
        }
        survived[s] = k;
      }
      for (let s = 0; s < N; s++) expect(survived[s]).toBe(o.survived_h_by_start[s]);
    });
  }

  it('islandedStep balances energy and serves nothing without a grid-forming source', () => {
    const r = islandedStep({ e_kwh: 0, fuel_gal: 0 }, { pv_kw: 50, critical_kw: 30 }, { battery: null, genset: null, strategy: 'LF' });
    expect(r.served_kw).toBe(0);
    expect(r.unserved_kw).toBe(30);
    const b = bat(400, 120);
    const g = gen(90);
    for (const [pvk, ck, e] of [[0, 60, 200], [100, 30, 390], [0, 150, 50], [10, 40, 40]]) {
      const x = islandedStep({ e_kwh: e, fuel_gal: 100 }, { pv_kw: pvk, critical_kw: ck }, { battery: b, genset: g, strategy: 'CC' });
      const f = x.flows;
      const supply = f.pv_used_kw + f.bess_discharge_kw + f.genset_kw + (pvk - f.pv_used_kw);
      const use = ck - x.unserved_kw + f.bess_aux_kw + f.bess_charge_kw + f.curtail_kw;
      expect(Math.abs(supply - use)).toBeLessThan(1e-9);
      expect(f.bess_charge_kw > 0 && f.bess_discharge_kw > 0).toBe(false);
    }
  });
});

describe('fix round v1 regressions (dispatch)', () => {
  it('REG F-9 test runs load the genset by the building load: same fuel and kWh with or without PV/BESS (seed 81)', () => {
    const { load, pv } = randomYear(81);
    const tests = testSchedule({ calendar: cal, test_hours_per_yr: 52 });
    const zero = new Float64Array(N);
    const mk = () => gen(150, { tank_gal: 500, dispatch_mode: 'emergency_only' });
    const base = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: zero, genset: mk(), rate_index: RI, tariff: TARIFF,
      dispatch: { peak_shaving: false, allow_export: false, export_cap_kw: 0 }, test_hours: tests });
    const proj = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: bat(400, 120), genset: mk(), rate_index: RI,
      tariff: TARIFF, dispatch: {}, test_hours: tests });
    expect(base.annual.genset_fuel_gal).toBeGreaterThan(0);
    expect(proj.annual.genset_fuel_gal).toBe(base.annual.genset_fuel_gal);
    expect(proj.annual.genset_kwh).toBe(base.annual.genset_kwh);
    // Hourly energy balance still holds in test hours (PV displaced by the test becomes surplus).
    const H = proj.hourly;
    for (let h = 0; h < N; h++) {
      if (!tests[h]) continue;
      const supply = pv[h] + H.genset_kw[h] + H.bess_discharge_kw[h] + H.grid_import_kw[h];
      const use = load[h] + H.bess_aux_kw[h] + H.bess_charge_kw[h] + H.grid_export_kw[h] + H.curtail_kw[h];
      expect(Math.abs(supply - use)).toBeLessThan(BALANCE_TOL_KWH);
    }
  });

  it('REG F-04 a grid-following battery (grid_forming false) cannot form an island; with a genset it is not dispatched islanded', () => {
    const b = { ...bat(400, 120), grid_forming: false };
    const r = islandedStep({ e_kwh: 300, fuel_gal: 0 }, { pv_kw: 50, critical_kw: 30 }, { battery: b, genset: null, strategy: 'LF' });
    expect(r.served_kw).toBe(0);
    expect(r.unserved_kw).toBe(30);
    expect(r.state_next.e_kwh).toBe(300);
    const g = gen(90);
    const x = islandedStep({ e_kwh: 300, fuel_gal: 100 }, { pv_kw: 0, critical_kw: 60 }, { battery: b, genset: g, strategy: 'LF' });
    expect(x.flows.bess_discharge_kw).toBe(0);
    expect(x.flows.genset_kw).toBeGreaterThan(0);
    // default (absent) and explicit true behave as grid-forming
    const y = islandedStep({ e_kwh: 300, fuel_gal: 0 }, { pv_kw: 0, critical_kw: 30 }, { battery: { ...b, grid_forming: true }, genset: null, strategy: 'LF' });
    expect(y.unserved_kw).toBe(0);
  });

  for (const [seed, withGen] of [[91, true], [92, false]]) {
    it(`REG F-04 islandedStep with grid_forming false matches outage.js exactly (seed ${seed}, gen=${withGen})`, () => {
      const { load, pv, crit } = randomYear(seed);
      const b = { ...bat(400, 120), grid_forming: false };
      const g = withGen ? gen(90, { tank_gal: 120 }) : null;
      const d = runDispatch({ calendar: cal, load_kw: load, pv_ac_kw: pv, battery: b, genset: g, rate_index: RI, tariff: TARIFF, dispatch: {} });
      const D = 24;
      const o = simulateOutages({ pv_ac_kw: pv, critical_kw: crit, e_start_kwh: d.e_start_kwh, fuel_start_gal: d.fuel_start_gal,
        battery: b, genset: g, strategy: 'LF', duration_h: D, max_duration_h: D });
      expect(o.grid_forming).toBe(withGen);
      for (let s = 0; s < N; s += 1) {
        let st = { e_kwh: d.e_start_kwh[s], fuel_gal: g ? d.fuel_start_gal[s] : 0 };
        let k = 0;
        for (; k < D; k++) {
          const idx = (s + k) % N;
          const r = islandedStep(st, { pv_kw: pv[idx], critical_kw: crit[idx] }, { battery: b, genset: g, strategy: 'LF' });
          st = r.state_next;
          if (r.unserved_kw > 1e-9) break;
        }
        expect(k).toBe(o.survived_h_by_start[s]);
      }
    });
  }
});

describe('REG D-06 early-exit bisection trials keep the dispatch exact', () => {
  for (const seed of [101, 102]) {
    it(`REG D-06 every month's recorded peak import is within the bisected target and runs are deterministic (seed ${seed})`, () => {
      const { load, pv } = randomYear(seed);
      const args = { calendar: cal, load_kw: load, pv_ac_kw: pv, battery: bat(600, 200), rate_index: RI, tariff: TARIFF, dispatch: {} };
      const a = runDispatch(args);
      const b = runDispatch(args);
      expect(Array.from(b.hourly.grid_import_kw)).toEqual(Array.from(a.hourly.grid_import_kw));
      expect(Array.from(b.target_kw)).toEqual(Array.from(a.target_kw));
      for (let m = 0; m < 12; m++) {
        let mx = 0;
        for (let h = cal.month_start_hour[m]; h < cal.month_start_hour[m + 1]; h++) if (a.hourly.grid_import_kw[h] > mx) mx = a.hourly.grid_import_kw[h];
        expect(mx).toBeLessThanOrEqual(a.target_kw[m] + 1e-6);
      }
    });
  }
});
