// Unit tests for outage.js. Owner: load-resilience-analyst (Amara).
// batteryStep / gensetStep (storage-generation-modeler) and EngineError (data-schema-engineer) are mocked below with
// faithful implementations of the ADR 0002 §3.3 / §3.4 / §0.5 contracts, so these tests do not depend on those files.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls = vi.hoisted(() => ({ battery: [], genset: [] }));

vi.mock('./errors.js', () => ({
  EngineError: class EngineError extends Error {
    constructor(code, path, message, details) {
      super(message || code);
      this.code = code;
      this.path = path;
      this.details = details;
    }
  },
}));

vi.mock('./battery.js', () => ({
  batteryStep(p, e, req, { allow_below_floor = false } = {}) {
    calls.battery.push({ e, req, allow_below_floor });
    if (!p.present || req === 0) return { e_kwh_next: e, charge_kw: 0, discharge_kw: 0, loss_kwh: 0 };
    if (req > 0) {
      const lim = allow_below_floor ? p.e_min_kwh : p.e_floor_kwh;
      const d = Math.min(req, p.kw, Math.max(0, e - lim) * p.eta_d);
      const drawn = d / p.eta_d;
      return { e_kwh_next: e - drawn, charge_kw: 0, discharge_kw: d, loss_kwh: drawn - d };
    }
    const c = Math.min(-req, p.kw, Math.max(0, p.e_max_kwh - e) / p.eta_c);
    return { e_kwh_next: e + c * p.eta_c, charge_kw: c, discharge_kw: 0, loss_kwh: c - c * p.eta_c };
  },
}));

vi.mock('./genset.js', () => ({
  gensetStep(p, fuel, req, strategy) {
    calls.genset.push({ fuel, req, strategy });
    if (!p.present || req <= 0 || fuel <= 0) return { p_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel, running: false, excess_kw: 0 };
    const pk = strategy === 'CC' ? p.rated_kw : Math.min(p.rated_kw, Math.max(req, p.p_min_kw));
    const rate = p.f0 * p.rated_kw + p.f1 * pk;
    if (rate > fuel) return { p_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel, running: false, excess_kw: 0 };
    return { p_kw: pk, fuel_used_gal: rate, fuel_gal_next: fuel - rate, running: true, excess_kw: Math.max(0, pk - req) };
  },
}));

import { simulateOutages, MAX_OUTAGE_H } from './outage.js';

const N = 8760;
const arr = (v) => new Float64Array(N).fill(v);

function bat({ kwh = 100, kw = 50, aux = 0, eta = 1, soc_min = 0, floor = null } = {}) {
  return {
    present: kw > 0 && kwh > 0, capacity_kwh: kwh, kw, eta_c: eta, eta_d: eta,
    e_min_kwh: soc_min * kwh, e_max_kwh: kwh, e_floor_kwh: floor === null ? soc_min * kwh : floor * kwh, aux_kw: aux,
  };
}
function gen({ rated = 20, pmin = 6, f0 = 0, f1 = 0.1, tank = 5 } = {}) {
  return { present: rated > 0, rated_kw: rated, p_min_kw: pmin, f0, f1, tank_gal: tank };
}
const NO_BAT = { present: false, kw: 0, aux_kw: 0 };
const NO_GEN = { present: false, rated_kw: 0 };

function run(over = {}) {
  return simulateOutages({
    pv_ac_kw: arr(0), critical_kw: arr(10), e_start_kwh: arr(100), fuel_start_gal: arr(0),
    battery: bat(), genset: NO_GEN, strategy: 'LF', duration_h: 24, ...over,
  });
}

beforeEach(() => { calls.battery.length = 0; calls.genset.length = 0; });

describe('hand-computed small cases', () => {
  it('battery only: 100 kWh at 10 kW critical survives exactly 10 h; D=24 -> 14 h x 10 kW = 140 kWh unserved', () => {
    const r = run();
    expect(r.starts_evaluated).toBe(8760);
    expect(r.fraction_survived).toBe(0); // 24 h not survivable
    for (let d = 1; d <= 10; d++) expect(r.survival_by_duration[d - 1]).toBe(1);
    for (let d = 11; d <= 336; d++) expect(r.survival_by_duration[d - 1]).toBe(0);
    expect(r.worst_survived_h).toBe(10);
    expect(r.worst_start_hour).toBe(0); // all tie: earliest
    expect(r.unserved_critical_kwh_mean).toBe(140);
    expect(r.unserved_critical_kwh_worst).toBe(140);
    expect(r.unserved_critical_hours_mean).toBe(14);
    expect(r.fuel_used_gal_mean).toBe(0);
    expect(r.grid_forming).toBe(true);
  });

  it('battery + genset: 10 h battery then 5 gal at 1 gal/h (LF, 10 kW x 0.1 gal/kWh) = 5 more hours (15 h); D=24 -> 90 kWh unserved, 5 gal used', () => {
    const r = run({ genset: gen(), fuel_start_gal: arr(5) });
    expect(r.worst_survived_h).toBe(15);
    expect(r.survival_by_duration[14]).toBe(1);
    expect(r.survival_by_duration[15]).toBe(0);
    expect(r.unserved_critical_kwh_mean).toBe(90);
    expect(r.unserved_critical_hours_mean).toBe(9);
    expect(r.fuel_used_gal_mean).toBe(5);
    expect(r.fuel_used_gal_max).toBe(5);
  });

  it('D=15 with the same system survives every start (fraction 1, no unserved energy)', () => {
    const r = run({ genset: gen(), fuel_start_gal: arr(5), duration_h: 15 });
    expect(r.fraction_survived).toBe(1);
    expect(r.unserved_critical_kwh_mean).toBe(0);
    expect(r.fuel_used_gal_mean).toBe(5);
  });

  it('PV serves first: 6 kW PV against 10 kW critical leaves 4 kW for the battery -> 25 h (100 / 4)', () => {
    const r = run({ pv_ac_kw: arr(6), duration_h: 24 });
    expect(r.fraction_survived).toBe(1);
    expect(r.worst_survived_h).toBe(25);
  });

  it('battery aux load is part of the demand: 10 kW + 5 kW aux on 100 kWh -> 6 h (floor 100/15)', () => {
    const r = run({ battery: bat({ aux: 5 }) });
    expect(r.worst_survived_h).toBe(6);
  });

  it('PV surplus charges the battery (never in the same hour as a discharge)', () => {
    // critical 10, PV 30 (all hours): surplus 20 kW charges; battery starts at 0 and never needs to discharge.
    const r = run({ pv_ac_kw: arr(30), e_start_kwh: arr(0), duration_h: 24 });
    expect(r.fraction_survived).toBe(1);
    expect(calls.battery.every((c) => c.req < 0)).toBe(true);
  });

  it('no battery, no PV, no genset: survival is 0 (REQ-ENG-11 AC4)', () => {
    const r = run({ battery: NO_BAT, genset: NO_GEN, e_start_kwh: arr(0) });
    expect(r.fraction_survived).toBe(0);
    expect(r.survival_by_duration.every((x) => x === 0)).toBe(true);
    expect(r.worst_survived_h).toBe(0);
    expect(r.warnings).toEqual([]); // no PV, so no ISLAND_NO_GRID_FORMING
  });
});

describe('topology rule (grid-forming source required to island)', () => {
  it('PV-only system serves 0 islanded PV, survival 0, warns ISLAND_NO_GRID_FORMING', () => {
    const r = run({ pv_ac_kw: arr(500), battery: NO_BAT, genset: NO_GEN, e_start_kwh: arr(0) });
    expect(r.grid_forming).toBe(false);
    expect(r.fraction_survived).toBe(0);
    expect(r.survival_by_duration[0]).toBe(0);
    expect(r.unserved_critical_kwh_mean).toBe(240); // all 24 h x 10 kW unserved: PV contributes 0
    expect(r.unserved_critical_hours_mean).toBe(24);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ code: 'ISLAND_NO_GRID_FORMING', severity: 'warn', module: 'outage' });
    expect(calls.battery).toHaveLength(0);
    expect(calls.genset).toHaveLength(0);
  });

  it('a battery with kw = 0 is not grid-forming either', () => {
    const r = run({ pv_ac_kw: arr(500), battery: { ...bat(), kw: 0, present: false }, e_start_kwh: arr(0) });
    expect(r.fraction_survived).toBe(0);
    expect(r.warnings[0].code).toBe('ISLAND_NO_GRID_FORMING');
  });

  it('PV + genset (genset forms the grid): PV is used and cuts fuel burn', () => {
    // critical 10, PV 10: genset never needs to run; survives everything with 0 fuel used.
    const r = run({ pv_ac_kw: arr(10), battery: NO_BAT, genset: gen({ tank: 5 }), fuel_start_gal: arr(5), duration_h: 100 });
    expect(r.fraction_survived).toBe(1);
    expect(r.fuel_used_gal_mean).toBe(0);
    expect(r.warnings).toEqual([]);
  });
});

describe('initial state per start hour (REQ-NEG-04)', () => {
  it('uses e_start_kwh[s] for each start: one forced-empty hour is the worst start and survives 0 h', () => {
    const e = arr(100);
    e[500] = 0;
    const r = run({ e_start_kwh: e });
    expect(r.worst_start_hour).toBe(500);
    expect(r.worst_survived_h).toBe(0);
    // every other start has the full 10 h; exactly one start survives only 0 h
    expect(r.survival_by_duration[0]).toBe(8759 / 8760);
    expect(r.survival_by_duration[9]).toBe(8759 / 8760);
  });

  it('the simulation starts at the dispatch SOC, not at 100 %: a half-full battery survives 5 h not 10 h', () => {
    const r = run({ e_start_kwh: arr(50) });
    expect(r.worst_survived_h).toBe(5);
    expect(calls.battery[0].e).toBe(50);
    // the first battery call of every start has e equal to that start's e_start (never e_max = 100)
    expect(calls.battery.some((c) => c.e === 100)).toBe(false);
  });

  it('start-specific fuel inventory is honoured', () => {
    const f = arr(5);
    f[100] = 0;
    const r = run({ genset: gen(), fuel_start_gal: f, e_start_kwh: arr(0) });
    expect(r.worst_start_hour).toBe(100);
    expect(r.worst_survived_h).toBe(0);
  });

  it('missing/short state arrays are an EngineError, never a silent default to full', () => {
    expect(() => run({ e_start_kwh: undefined })).toThrow(expect.objectContaining({ code: 'LENGTH' }));
    expect(() => run({ fuel_start_gal: new Float64Array(10) })).toThrow(expect.objectContaining({ code: 'LENGTH' }));
  });

  it('outage hours release the resilience SOC floor (allow_below_floor = true), down to e_min', () => {
    const r = run({ battery: bat({ floor: 0.5 }), e_start_kwh: arr(100) });
    expect(r.worst_survived_h).toBe(10); // uses all 100 kWh, not just the 50 above the floor
    expect(calls.battery.filter((c) => c.req > 0).every((c) => c.allow_below_floor === true)).toBe(true);
  });
});

describe('wrap-around at year end', () => {
  it('a start at hour 8758 continues into January (hours 0..): Jan load decides the result', () => {
    const crit = arr(0);
    for (let h = 0; h < 4; h++) crit[h] = 10; // only Jan 1 00:00-04:00 has load
    const e = arr(1000);
    e[8758] = 20; // only 2 h of Jan load can be served
    const r = run({ critical_kw: crit, e_start_kwh: e, duration_h: 12, battery: bat({ kwh: 1000, kw: 50 }) });
    // hours 8758, 8759 carry no load (k = 0, 1); Jan 0 (k=2) and Jan 1 (k=3) are served from 20 kWh; Jan 2 (k=4) fails.
    expect(r.survived_h_by_start[8758]).toBe(4);
    // a start at 8000 never reaches January within 12 h (survives the whole 336 h cap: 8000+336 < 8760 only for hours with no load)
    expect(r.survived_h_by_start[8000]).toBe(336);
    // a start at hour 0 sees 40 kWh of load with 1000 kWh: fine
    expect(r.survived_h_by_start[0]).toBe(336);
    expect(r.worst_start_hour).toBe(8758);
  });

  it('start at hour 8759 wraps for the full 336 h; PV profile index wraps too', () => {
    const pv = arr(0);
    pv[0] = 10; // January hour 0 has PV that covers the load
    const crit = arr(0);
    crit[0] = 10;
    crit[1] = 10;
    const e = arr(0);
    e[8759] = 0;
    const r = run({ pv_ac_kw: pv, critical_kw: crit, e_start_kwh: e, duration_h: 4, battery: bat({ kwh: 100, kw: 50 }) });
    // start 8759: k=0 (no load), k=1 = hour 0: PV serves 10 (ok), k=2 = hour 1: load 10, no PV, battery empty -> fails (survived 2)
    expect(r.survived_h_by_start[8759]).toBe(2);
  });
});

describe('survival curve properties', () => {
  // Deterministic pseudo-data: PV bell by hour of day, critical load varying with hour, state of charge varying by start.
  function scenario(kwh) {
    const pv = new Float64Array(N);
    const crit = new Float64Array(N);
    const e = new Float64Array(N);
    const f = new Float64Array(N);
    for (let h = 0; h < N; h++) {
      const hod = h % 24;
      pv[h] = hod >= 7 && hod <= 17 ? 40 - Math.abs(12 - hod) * 6 : 0;
      crit[h] = 12 + (hod % 5) + (h % 168 < 24 ? 3 : 0);
      e[h] = kwh * (0.2 + 0.6 * ((h * 7) % 100) / 100);
      f[h] = 15 + ((h * 13) % 10);
    }
    return { pv_ac_kw: pv, critical_kw: crit, e_start_kwh: e, fuel_start_gal: f, battery: bat({ kwh, kw: 40 }), genset: gen({ rated: 30, pmin: 9, f0: 0.01, f1: 0.07, tank: 24 }), strategy: 'LF' };
  }

  it('survival_by_duration has 336 points, is monotone non-increasing, and equals fraction_survived at D (REQ-ENG-12 AC1)', () => {
    for (const D of [1, 24, 72, 168, 336]) {
      const r = simulateOutages({ ...scenario(200), duration_h: D });
      expect(r.survival_by_duration).toHaveLength(336);
      for (let i = 1; i < 336; i++) expect(r.survival_by_duration[i]).toBeLessThanOrEqual(r.survival_by_duration[i - 1]);
      expect(Math.abs(r.fraction_survived - r.survival_by_duration[D - 1])).toBeLessThanOrEqual(1e-12);
      expect(r.survival_by_duration.every((x) => x >= 0 && x <= 1)).toBe(true);
    }
  });

  it('survival never increases with D, and never decreases with a bigger battery (same absolute start energy)', () => {
    const small = simulateOutages({ ...scenario(100), duration_h: 72 });
    const big = simulateOutages({ ...scenario(100), battery: bat({ kwh: 400, kw: 40 }), duration_h: 72 });
    for (let i = 0; i < 336; i++) expect(big.survival_by_duration[i]).toBeGreaterThanOrEqual(small.survival_by_duration[i]);
    const short = simulateOutages({ ...scenario(100), duration_h: 24 });
    const long = simulateOutages({ ...scenario(100), duration_h: 168 });
    expect(long.fraction_survived).toBeLessThanOrEqual(short.fraction_survived);
  });

  it('max_duration_h = duration_h (sizing mode) gives the same fraction, worst hour and unserved stats', () => {
    const full = simulateOutages({ ...scenario(200), duration_h: 72 });
    const fast = simulateOutages({ ...scenario(200), duration_h: 72, max_duration_h: 72 });
    expect(fast.survival_by_duration).toHaveLength(72);
    expect(fast.fraction_survived).toBe(full.fraction_survived);
    expect(fast.unserved_critical_kwh_mean).toBe(full.unserved_critical_kwh_mean);
    expect(fast.fuel_used_gal_mean).toBe(full.fuel_used_gal_mean);
    expect(fast.survival_by_duration).toEqual(full.survival_by_duration.slice(0, 72));
  });

  it('is deterministic and does not mutate its inputs', () => {
    const inp = { ...scenario(150), duration_h: 48 };
    const snap = [Array.from(inp.pv_ac_kw), Array.from(inp.critical_kw), Array.from(inp.e_start_kwh), Array.from(inp.fuel_start_gal)];
    const a = simulateOutages(inp);
    const b = simulateOutages(inp);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b)); // same bytes
    expect(Array.from(inp.pv_ac_kw)).toEqual(snap[0]);
    expect(Array.from(inp.critical_kw)).toEqual(snap[1]);
    expect(Array.from(inp.e_start_kwh)).toEqual(snap[2]);
    expect(Array.from(inp.fuel_start_gal)).toEqual(snap[3]);
  });

  it('evaluates exactly 8,760 starts and no result value is NaN/Infinity', () => {
    const r = simulateOutages({ ...scenario(150), duration_h: 72 });
    expect(r.starts_evaluated).toBe(8760);
    expect(r.survived_h_by_start).toHaveLength(8760);
    for (const k of ['fraction_survived', 'unserved_critical_kwh_mean', 'unserved_critical_kwh_worst', 'unserved_critical_hours_mean', 'fuel_used_gal_mean', 'fuel_used_gal_max']) {
      expect(Number.isFinite(r[k])).toBe(true);
    }
    expect(r.worst_start_hour).toBeGreaterThanOrEqual(0);
    expect(r.worst_start_hour).toBeLessThan(8760);
  });
});

describe('argument validation', () => {
  it('duration_h must be an integer within 1..336 and max_duration_h >= duration_h', () => {
    for (const d of [0, -1, 337, 1.5, NaN, undefined]) {
      expect(() => run({ duration_h: d })).toThrow(expect.objectContaining({ code: 'OUT_OF_RANGE' }));
    }
    expect(() => run({ duration_h: 48, max_duration_h: 24 })).toThrow(expect.objectContaining({ code: 'OUT_OF_RANGE' }));
    expect(MAX_OUTAGE_H).toBe(336);
  });
});

describe('performance (ADR §3.12 budget: whole runAnalysis <= 500 ms)', () => {
  it('worst case D = 336, 336-h curve, battery + genset with mocked steps', () => {
    const inp = {
      pv_ac_kw: arr(5), critical_kw: arr(10), e_start_kwh: arr(100), fuel_start_gal: arr(200),
      battery: bat(), genset: gen({ tank: 200 }), strategy: 'LF', duration_h: 336,
    };
    const t0 = process.hrtime.bigint();
    simulateOutages(inp);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    // Informational ceiling only (CI noise): the budget share for outage is checked in the report.
    expect(ms).toBeLessThan(5000);
    console.log(`outage worst-case wall time (mocked steps, incl. call recording): ${ms.toFixed(0)} ms`);
  });
});

describe('REG Grace-F04 grid_forming battery flag', () => {
  it('REG Grace-F04 grid_forming=false battery cannot form the island; absent/true can', () => {
    const base = { pv_ac_kw: arr(50), genset: NO_GEN };
    const off = run({ ...base, battery: { ...bat(), grid_forming: false } });
    expect(off.grid_forming).toBe(false);
    expect(off.fraction_survived).toBe(0);
    expect(off.warnings.some((w) => w.code === 'ISLAND_NO_GRID_FORMING')).toBe(true);
    expect(run({ ...base, battery: bat() }).grid_forming).toBe(true);
    expect(run({ ...base, battery: { ...bat(), grid_forming: true } }).grid_forming).toBe(true);
  });
  it('REG Grace-F04 grid_forming=false battery with a genset: genset forms, battery does not discharge', () => {
    const r = run({ battery: { ...bat(), grid_forming: false }, genset: gen({ rated: 20, tank: 100 }), fuel_start_gal: arr(100) });
    expect(r.grid_forming).toBe(true);
    expect(calls.battery.length).toBe(0);
  });
});
