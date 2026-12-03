// dispatch.js: deterministic 8,760-hour rule-based dispatch (grid-connected) and the islanded hour.
// Owner: dispatch-optimization-engineer (Ingrid). Contract: app/docs/adr/0002-contracts.md §3.6.
// Sources: docs/06 §6.2 (grid-connected priority, monthly peak-shaving target by bisection, "upper bound" label)
//          [S19 H][S20 M]; docs/06 §6.3 (islanded PV -> BESS -> genset, LF/CC) [S21 M]; docs/01 (grid-forming rule,
//          resilience SOC floor) [S04 H]; docs/05 §5.2 (emergency-only genset) [S35 H]; REQ-ENG-08/09/10.
//
// Grid-connected hour h (priority order, docs/06 §6.2):
//   0. Genset test hour (emergency-only units run only here, REQ-ENG-08 AC1): LF at max(deficit, p_min). Output beyond
//      the deficit is dumped (load bank) and booked as curtail_kw: genset energy is never exported or stored.
//   1. PV serves load + battery aux load.
//   2. Surplus PV charges the BESS (power, SOC_max limits).
//   3. Remaining surplus is exported (tariff export mode != 'none', allow_export, up to export_cap_kw) or curtailed.
//   4. Deficit: BESS discharges (a) down to the monthly peak-shaving target T_m (net − T_m), then (b) in TOU on-peak
//      hours (rate_index.on_peak_mask = 1) for the rest of the deficit, using only stored energy above the resilience
//      floor PLUS a same-day shaving reserve (energy still needed to hold T_m for the rest of the day). The reserve is
//      the documented refinement of docs/06's "SOC > SOC_reserve" so TOU arbitrage cannot spend the energy that
//      protects the demand peak (demand charges dominate: $16.75/kW-month vs a $0.083/kWh TOU spread on the sample).
//   5. Economic genset (only with economic_allowed, REQ-ENG-08 AC2): if import still exceeds T_m, LF genset for the
//      excess (only when p_min fits under the import, so it never exports).
//   6. TOU-aware grid charging: in hours that are not on-peak AND whose energy rate equals that month's lowest rate,
//      the BESS recharges from the grid, capped so import never exceeds T_m (no new facility or on-peak peak).
//   7. The remainder is imported.
// Energy balance (ADR §3.6): pv + discharge + genset + import = load + aux + charge + export + curtail (1e-6 kWh).
//
// T_m: per month, the lowest target for which the full rule set above (perfect foresight within the month, starting
// from the simulated SOC at the month start) keeps every hour's import <= T_m; bisection on [0, month peak of
// load + aux − PV]. The bracket top is always feasible, so the result is always a feasible target.
// Demand savings computed from it are an UPPER BOUND (docs/06 §6.2, REQ-ENG-10 AC3).
//
// Battery arithmetic is identical to battery.js batteryStep (same formulas, inlined in the hot loop for speed; a test
// asserts bit-identity). Grid-connected fuel: the tank is refilled to tank_gal at the start of any hour that follows a
// non-running hour (fuel delivery is available while the grid is up), so fuel_start_gal = tank_gal except during
// consecutive economic run hours.
//
// Pure, deterministic, no rounding, no clock, no randomness, no I/O. Inputs are never mutated.

import { EngineError, warn } from './errors.js';
import { batteryStep, equivalentFullCycles } from './battery.js';
import { gensetStep, gensetMayRun } from './genset.js';
import { holdSpinningReserve, placeReserveCommit, reserveFraction, OUTAGE_TOL_KW } from './outage.js';

const N = 8760;
export const BALANCE_TOL_KWH = 1e-6;
export const PEAK_TOL_KW_DEFAULT = 1e-6;
const FEAS_TOL_KW = 1e-9;

function checkLen(a, name) {
  if (!a || typeof a.length !== 'number' || a.length !== N) {
    throw new EngineError('LENGTH', name, `${name} must have exactly ${N} values.`, { got: a ? a.length : null });
  }
}

function zeros() {
  return new Float64Array(N);
}

/**
 * Build the immutable dispatch context shared by the bisection trials and the recorded run.
 * Extra optional args beyond ADR §3.6 (additive): kwh_usable (nominal, for FEC), peak_tolerance_kw.
 */
export function makeGridCtx({ calendar, load_kw, pv_ac_kw, battery, genset, rate_index, tariff, dispatch, test_hours }) {
  checkLen(load_kw, 'load_kw');
  checkLen(pv_ac_kw, 'pv_ac_kw');
  const bat = battery && battery.present ? battery : null;
  const gen = genset && genset.present ? genset : null;
  const d = dispatch || {};
  const exportMode = tariff && tariff.export ? tariff.export.mode : 'none';
  const exportAllowed = d.allow_export !== false && exportMode !== 'none';
  let exportCap = Infinity;
  if (d.export_cap_kw !== null && d.export_cap_kw !== undefined) exportCap = Math.max(0, d.export_cap_kw);
  if (!exportAllowed) exportCap = 0;

  const onPeak = new Uint8Array(N);
  const cheap = new Uint8Array(N);
  const msh = calendar.month_start_hour;
  if (rate_index) {
    checkLen(rate_index.on_peak_mask, 'rate_index.on_peak_mask');
    checkLen(rate_index.energy_rate_usd_per_kwh, 'rate_index.energy_rate_usd_per_kwh');
    for (let m = 0; m < 12; m++) {
      let minRate = Infinity;
      for (let h = msh[m]; h < msh[m + 1]; h++) {
        if (rate_index.energy_rate_usd_per_kwh[h] < minRate) minRate = rate_index.energy_rate_usd_per_kwh[h];
      }
      for (let h = msh[m]; h < msh[m + 1]; h++) {
        onPeak[h] = rate_index.on_peak_mask[h] ? 1 : 0;
        cheap[h] = !onPeak[h] && rate_index.energy_rate_usd_per_kwh[h] === minRate ? 1 : 0;
      }
    }
  } else {
    // No tariff index: no TOU discharge; grid charging allowed in every hour (still capped by T_m).
    for (let h = 0; h < N; h++) cheap[h] = 1;
  }
  const test = new Uint8Array(N);
  if (test_hours) {
    checkLen(test_hours, 'test_hours');
    for (let h = 0; h < N; h++) test[h] = test_hours[h] ? 1 : 0;
  }
  const aux = bat ? bat.aux_kw : 0;
  let econ = false;
  if (gen) econ = gensetMayRun(gen, { islanded: false, is_test_hour: false });
  return {
    calendar, load: load_kw, pv: pv_ac_kw, bat, gen, aux, onPeak, cheap, test,
    exportCap, peakShaving: d.peak_shaving !== false, econ,
    reserveAfter: new Float64Array(24),
  };
}

// Scratch layout for one hour's flows.
const F_PV_USED = 0, F_CH = 1, F_DIS = 2, F_GEN = 3, F_IMP = 4, F_EXP = 5, F_CURT = 6, F_E = 7, F_FUEL = 8, F_FUELUSED = 9, F_RUN = 10, F_ECON = 11;

/**
 * The one grid-connected hour (shared by bisection trials, the recorded run and gridStep).
 * Writes flows into `o` (Float64Array(12)).
 */
function hour(c, h, T, e, fuel, reserveAfterKwh, o) {
  const load = c.load[h];
  const pv = c.pv[h];
  const demand = load + c.aux;
  const bat = c.bat;
  const gen = c.gen;
  let genP = 0, genServe = 0, fuelUsed = 0, running = 0, econRun = 0;
  let curt = 0;
  if (gen && c.test[h] && fuel > 0) {
    // Ruth F-9: a scheduled test run is loaded by the BUILDING load (max(load, p_min)), independent of PV and BESS,
    // so the project's test-run fuel equals the do-nothing baseline's (pv = 0, no BESS) and is not a spurious credit.
    // The genset serves up to the full demand; PV that it displaces becomes surplus (BESS charge -> export -> curtail).
    const testReq = load > gen.p_min_kw ? load : gen.p_min_kw > 0 ? gen.p_min_kw : load;
    const g = gensetStep(gen, fuel, testReq, 'LF');
    if (g.p_kw > 0) {
      genP = g.p_kw;
      genServe = genP < demand ? genP : demand;
      curt += genP - genServe; // load-bank excess of a test run
      fuelUsed += g.fuel_used_gal;
      fuel = g.fuel_gal_next;
      running = 1;
    }
  }
  const net = demand - pv - genServe;
  let ch = 0, dis = 0, imp = 0, exp = 0;
  if (net < 0) {
    let surplus = -net;
    if (bat) {
      const room = bat.e_max_kwh - e > 0 ? (bat.e_max_kwh - e) / bat.eta_c : 0;
      ch = surplus < bat.kw ? surplus : bat.kw;
      if (room < ch) ch = room;
      e += ch * bat.eta_c;
      surplus -= ch;
    }
    exp = surplus < c.exportCap ? surplus : c.exportCap;
    curt += surplus - exp;
  } else {
    if (bat && net > 0) {
      const availE = e - bat.e_floor_kwh > 0 ? e - bat.e_floor_kwh : 0;
      let dS = 0;
      if (c.peakShaving && net > T) {
        dS = net - T;
        if (bat.kw < dS) dS = bat.kw;
        if (availE * bat.eta_d < dS) dS = availE * bat.eta_d;
      }
      let dT = 0;
      if (c.onPeak[h]) {
        const left = availE - dS / bat.eta_d - reserveAfterKwh;
        if (left > 0) {
          dT = net - dS;
          if (bat.kw - dS < dT) dT = bat.kw - dS;
          if (left * bat.eta_d < dT) dT = left * bat.eta_d;
          if (dT < 0) dT = 0;
        }
      }
      dis = dS + dT;
      // Same final clamp as battery.js batteryStep, so the trajectory is bit-identical to it.
      if (bat.kw < dis) dis = bat.kw;
      if (availE * bat.eta_d < dis) dis = availE * bat.eta_d;
      e -= dis / bat.eta_d;
    }
    imp = net - dis;
    if (c.econ && imp > T + FEAS_TOL_KW && fuel > 0 && imp >= gen.p_min_kw) {
      const g = gensetStep(gen, fuel, imp - T, 'LF');
      if (g.p_kw > 0 && g.p_kw <= imp) {
        genP += g.p_kw;
        imp -= g.p_kw;
        fuelUsed += g.fuel_used_gal;
        fuel = g.fuel_gal_next;
        running = 1;
        econRun = 1;
      }
    }
    if (bat && dis === 0 && c.cheap[h] && T - imp > 0) {
      const room = bat.e_max_kwh - e > 0 ? (bat.e_max_kwh - e) / bat.eta_c : 0;
      ch = T - imp;
      if (bat.kw < ch) ch = bat.kw;
      if (room < ch) ch = room;
      e += ch * bat.eta_c;
      imp += ch;
    }
  }
  o[F_PV_USED] = pv < load ? pv : load;
  o[F_CH] = ch; o[F_DIS] = dis; o[F_GEN] = genP; o[F_IMP] = imp; o[F_EXP] = exp; o[F_CURT] = curt;
  o[F_E] = e; o[F_FUEL] = fuel; o[F_FUELUSED] = fuelUsed; o[F_RUN] = running; o[F_ECON] = econRun;
}

// Same-day shaving reserve (stored kWh needed after hour k to hold T for the rest of the day, no recharge credited).
function fillReserve(c, dayStart, dayEnd, T) {
  const r = c.reserveAfter;
  const etaD = c.bat ? c.bat.eta_d : 1;
  let acc = 0;
  for (let k = dayEnd - 1; k >= dayStart; k--) {
    r[k - dayStart] = acc;
    if (c.peakShaving) {
      const net = c.load[k] + c.aux - c.pv[k];
      if (net > T) acc += (net - T) / etaD;
    }
  }
}

/**
 * Simulate hours [h0, h1) at target T. Returns max import; end state in st. Records into rec when given.
 * Hana D-06: a bisection trial (rec null) passes `stopAbove`; the run stops at the first hour whose import exceeds it
 * and returns that import. The caller only tests `maxImp <= stopAbove`, so feasibility decisions (and therefore every
 * target and every recorded flow) are bit-identical to the full-range run; the trial end state is discarded.
 */
function simRange(c, h0, h1, T, st, rec, o, stopAbove = Infinity) {
  let e = st.e;
  let fuel = st.fuel;
  let prevRun = st.prevRun;
  let maxImp = 0;
  const tank = c.gen ? c.gen.tank_gal : 0;
  for (let ds = h0; ds < h1; ds += 24) {
    const de = ds + 24 < h1 ? ds + 24 : h1;
    if (c.bat) fillReserve(c, ds, de, T);
    for (let h = ds; h < de; h++) {
      if (c.gen && !prevRun) fuel = tank;
      if (rec) { rec.e_start_kwh[h] = e; rec.fuel_start_gal[h] = fuel; }
      hour(c, h, T, e, fuel, c.bat ? c.reserveAfter[h - ds] : 0, o);
      e = o[F_E];
      fuel = o[F_FUEL];
      prevRun = o[F_RUN] === 1;
      if (o[F_IMP] > maxImp) {
        maxImp = o[F_IMP];
        if (maxImp > stopAbove) return maxImp; // infeasible trial: decided (D-06)
      }
      if (rec) {
        rec.pv_used_kw[h] = o[F_PV_USED];
        rec.bess_charge_kw[h] = o[F_CH];
        rec.bess_discharge_kw[h] = o[F_DIS];
        rec.genset_kw[h] = o[F_GEN];
        rec.grid_import_kw[h] = o[F_IMP];
        rec.grid_export_kw[h] = o[F_EXP];
        rec.curtail_kw[h] = o[F_CURT];
        rec.soc[h] = c.bat && c.bat.capacity_kwh > 0 ? e / c.bat.capacity_kwh : 0;
        rec.fuel_used[h] = o[F_FUELUSED];
        rec.econ[h] = o[F_ECON];
      }
    }
  }
  st.e = e;
  st.fuel = fuel;
  st.prevRun = prevRun;
  return maxImp;
}

function monthTarget(c, m, st, tol, o) {
  const msh = c.calendar.month_start_hour;
  const h0 = msh[m], h1 = msh[m + 1];
  let hi = 0;
  for (let h = h0; h < h1; h++) {
    const net = c.load[h] + c.aux - c.pv[h];
    if (net > hi) hi = net;
  }
  const canShave = c.peakShaving && (c.bat || c.econ);
  if (!canShave || hi <= 0) return hi;
  let lo = 0;
  const trial = { e: 0, fuel: 0, prevRun: false };
  // Check lo first: a battery may hold the whole month at 0 kW.
  trial.e = st.e; trial.fuel = st.fuel; trial.prevRun = st.prevRun;
  if (simRange(c, h0, h1, lo, trial, null, o, lo + FEAS_TOL_KW) <= lo + FEAS_TOL_KW) return lo;
  const t = tol > 1e-12 * hi ? tol : 1e-12 * hi;
  for (let it = 0; it < 200 && hi - lo > t; it++) {
    const mid = lo + (hi - lo) / 2;
    trial.e = st.e; trial.fuel = st.fuel; trial.prevRun = st.prevRun;
    if (simRange(c, h0, h1, mid, trial, null, o, mid + FEAS_TOL_KW) <= mid + FEAS_TOL_KW) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * Full-year dispatch (ADR §3.6). Optional extra args: kwh_usable (nominal usable kWh for FEC; default
 * battery.capacity_kwh), peak_tolerance_kw (bisection tolerance; default 1e-6 kW).
 */
export function runDispatch({
  calendar, load_kw, critical_kw = null, pv_ac_kw, battery = null, genset = null, rate_index = null, tariff = null,
  dispatch = null, test_hours = null, e0_kwh = undefined, kwh_usable = undefined, peak_tolerance_kw = PEAK_TOL_KW_DEFAULT,
}) {
  if (critical_kw !== null) checkLen(critical_kw, 'critical_kw');
  const c = makeGridCtx({ calendar, load_kw, pv_ac_kw, battery, genset, rate_index, tariff, dispatch, test_hours });
  const bat = c.bat;
  const rec = {
    pv_used_kw: zeros(), bess_charge_kw: zeros(), bess_discharge_kw: zeros(), soc: zeros(), genset_kw: zeros(),
    grid_import_kw: zeros(), grid_export_kw: zeros(), curtail_kw: zeros(),
    e_start_kwh: zeros(), fuel_start_gal: zeros(), fuel_used: zeros(), econ: new Uint8Array(N),
  };
  let e0 = 0;
  if (bat) {
    e0 = e0_kwh === undefined || e0_kwh === null ? bat.e_max_kwh : e0_kwh;
    if (!(e0 >= bat.e_min_kwh - 1e-9 && e0 <= bat.e_max_kwh + 1e-9)) {
      throw new EngineError('CONSTRAINT', 'e0_kwh', 'e0_kwh must lie within [e_min_kwh, e_max_kwh].', { value: e0 });
    }
  }
  const st = { e: e0, fuel: c.gen ? c.gen.tank_gal : 0, prevRun: false };
  const o = new Float64Array(12);
  const target = new Float64Array(12);
  const msh = calendar.month_start_hour;
  for (let m = 0; m < 12; m++) {
    const T = monthTarget(c, m, st, peak_tolerance_kw, o);
    target[m] = T;
    simRange(c, msh[m], msh[m + 1], T, st, rec, o);
  }

  const bess_aux_kw = zeros();
  const pv_copy = zeros();
  const net_load_kw = zeros();
  let pv_kwh = 0, curt = 0, imp = 0, exp = 0, chg = 0, dis = 0, gk = 0, fuel = 0, gh = 0, testFuel = 0, testH = 0, econH = 0;
  for (let h = 0; h < N; h++) {
    bess_aux_kw[h] = c.aux;
    pv_copy[h] = pv_ac_kw[h];
    net_load_kw[h] = load_kw[h] - pv_ac_kw[h];
    pv_kwh += pv_ac_kw[h];
    curt += rec.curtail_kw[h];
    imp += rec.grid_import_kw[h];
    exp += rec.grid_export_kw[h];
    chg += rec.bess_charge_kw[h];
    dis += rec.bess_discharge_kw[h];
    gk += rec.genset_kw[h];
    fuel += rec.fuel_used[h];
    if (rec.genset_kw[h] > 0) {
      gh++;
      if (c.test[h]) { testFuel += rec.fuel_used[h]; testH++; }
      if (rec.econ[h]) econH++;
    }
  }
  const usable = kwh_usable !== undefined && kwh_usable !== null ? kwh_usable : bat ? bat.capacity_kwh : 0;
  const fec = bat ? equivalentFullCycles({ discharge_kwh_ac: dis, eta_d: bat.eta_d, kwh_usable: usable }) : 0;

  const warnings = [];
  if (bat || c.econ) {
    warnings.push(warn('DEMAND_SAVINGS_UPPER_BOUND', 'dispatch',
      'Peak-shaving targets use perfect foresight within each month; demand savings are an upper bound (docs/06 §6.2).',
      { severity: 'info', result_key: 'annual.demand_savings_usd' }));
  }
  if (curt > 0 && c.exportCap < Infinity && pv_kwh > 0) {
    warnings.push(warn('EXPORT_CURTAILED', 'dispatch',
      `Export is limited (${c.exportCap === 0 ? 'non-export' : 'cap ' + c.exportCap + ' kW'}); surplus energy is curtailed.`,
      { severity: 'info', result_key: 'annual.curtailed_kwh' }));
  }

  return {
    hourly: {
      pv_ac_kw: pv_copy, pv_used_kw: rec.pv_used_kw, bess_charge_kw: rec.bess_charge_kw, bess_discharge_kw: rec.bess_discharge_kw,
      bess_aux_kw, soc: rec.soc, genset_kw: rec.genset_kw, grid_import_kw: rec.grid_import_kw,
      grid_export_kw: rec.grid_export_kw, curtail_kw: rec.curtail_kw, net_load_kw,
    },
    e_start_kwh: rec.e_start_kwh,
    fuel_start_gal: rec.fuel_start_gal,
    target_kw: target,
    annual: {
      pv_kwh, curtailed_kwh: curt, import_kwh: imp, export_kwh: exp, bess_charge_kwh: chg, bess_discharge_kwh: dis,
      bess_fec: fec, genset_kwh: gk, genset_fuel_gal: fuel, genset_hours: gh, test_fuel_gal: testFuel,
      test_hours: testH, non_emergency_hours: econH,
    },
    warnings,
  };
}

/** Monthly peak-shaving targets (ADR §3.6). net_load_kw = load − PV (kW); battery aux is added internally. */
export function findPeakTargets({ calendar, net_load_kw, battery, rate_index = null, tariff = null, e0_kwh, peak_tolerance_kw }) {
  checkLen(net_load_kw, 'net_load_kw');
  const load = new Float64Array(N);
  const pv = new Float64Array(N);
  for (let h = 0; h < N; h++) {
    if (net_load_kw[h] >= 0) load[h] = net_load_kw[h];
    else pv[h] = -net_load_kw[h];
  }
  const r = runDispatch({ calendar, load_kw: load, pv_ac_kw: pv, battery, rate_index, tariff,
    dispatch: { peak_shaving: true, allow_export: true, export_cap_kw: null }, e0_kwh, peak_tolerance_kw });
  return { target_kw: r.target_kw };
}

/**
 * One grid-connected hour (ADR §3.6). state = { e_kwh, fuel_gal }; inputs = { h, target_kw, reserve_after_kwh = 0 };
 * ctx = makeGridCtx(...). Same code path as runDispatch.
 */
export function gridStep(state, inputs, ctx) {
  const o = new Float64Array(12);
  hour(ctx, inputs.h, inputs.target_kw, state.e_kwh, state.fuel_gal, inputs.reserve_after_kwh || 0, o);
  return {
    state_next: { e_kwh: o[F_E], fuel_gal: o[F_FUEL] },
    flows: {
      pv_ac_kw: ctx.pv[inputs.h], pv_used_kw: o[F_PV_USED], bess_charge_kw: o[F_CH], bess_discharge_kw: o[F_DIS],
      bess_aux_kw: ctx.aux, genset_kw: o[F_GEN], grid_import_kw: o[F_IMP], grid_export_kw: o[F_EXP], curtail_kw: o[F_CURT],
      fuel_used_gal: o[F_FUELUSED],
    },
  };
}

/**
 * One islanded hour (ADR §3.6), critical load only. state = { e_kwh, fuel_gal };
 * ctx = { battery, genset, strategy, spinning_reserve_fraction = 0 }.
 * The hour model is IDENTICAL to outage.js simulateOutages (same batteryStep/gensetStep calls in the same order;
 * asserted by dispatch.test.js): grid-forming check -> PV -> BESS (allow_below_floor) -> genset LF/CC -> surplus
 * charges the BESS only if it did not discharge -> rest curtailed -> spinning reserve (V2-15, outage.js
 * holdSpinningReserve: same function, so the rule cannot drift). A reserve-only genset commitment is booked in
 * genset_kw and placed by outage.js placeReserveCommit (v4): it serves load (displacing BESS discharge, then PV),
 * then charges the BESS; only the rest is dumped in curtail_kw (energy balance holds). Extra outputs (additive): reserve_kw (r x demand),
 * reserve_held (false = the hour counts as unserved for survival, even when unserved_kw is 0). An hour survives iff
 * unserved_kw <= 1e-9 && reserve_held (same test as simulateOutages).
 */
export function islandedStep(state, { pv_kw, critical_kw }, ctx) {
  const bat = ctx.battery && ctx.battery.present ? ctx.battery : null;
  const gen = ctx.genset && ctx.genset.present ? ctx.genset : null;
  const strat = ctx.strategy === 'CC' ? 'CC' : 'LF';
  const rsv = reserveFraction(ctx.spinning_reserve_fraction);
  // Grace F-04: grid-forming battery = present && kw > 0 && grid_forming !== false (identical rule in outage.js).
  const batGfm = !!(bat && bat.kw > 0 && bat.grid_forming !== false);
  const genGfm = !!(gen && gen.rated_kw > 0);
  let e = state.e_kwh;
  let fuel = state.fuel_gal;
  const flows = { pv_used_kw: 0, bess_charge_kw: 0, bess_discharge_kw: 0, bess_aux_kw: bat ? bat.aux_kw : 0, genset_kw: 0, curtail_kw: 0 };
  if (!batGfm && !genGfm) {
    flows.curtail_kw = pv_kw;
    return { state_next: { e_kwh: e, fuel_gal: fuel }, flows, served_kw: 0, unserved_kw: critical_kw, reserve_kw: 0, reserve_held: true };
  }
  const demand = critical_kw + flows.bess_aux_kw;
  const pvUsed = pv_kw < demand ? pv_kw : demand;
  flows.pv_used_kw = pvUsed;
  let need = demand - pvUsed;
  let unserved = 0;
  let discharged = 0, genExcess = 0;
  const e0 = e;
  if (need > 0) {
    if (batGfm) {
      const r = batteryStep(bat, e, need, { allow_below_floor: true });
      e = r.e_kwh_next;
      discharged = r.discharge_kw;
      flows.bess_discharge_kw = discharged;
      need -= discharged;
    }
    if (need > 1e-9 && genGfm) {
      const g = gensetStep(gen, fuel, need, strat);
      fuel = g.fuel_gal_next;
      flows.genset_kw = g.p_kw;
      genExcess = g.excess_kw;
      need -= g.p_kw;
      if (g.excess_kw > 0) {
        if (discharged === 0 && batGfm) {
          const r = batteryStep(bat, e, -g.excess_kw);
          e = r.e_kwh_next;
          flows.bess_charge_kw = r.charge_kw;
          flows.curtail_kw = g.excess_kw - r.charge_kw;
        } else flows.curtail_kw = g.excess_kw;
      }
    }
    unserved = need > 0 ? need : 0;
  } else {
    const surplus = pv_kw - pvUsed;
    if (surplus > 0 && batGfm) {
      const r = batteryStep(bat, e, -surplus);
      e = r.e_kwh_next;
      flows.bess_charge_kw = r.charge_kw;
      flows.curtail_kw = surplus - r.charge_kw;
    } else flows.curtail_kw = surplus;
  }
  // reserve_held: true when r = 0; with r > 0, false for an hour with unserved load (no headroom left) or a short reserve.
  let held = !(rsv > 0 && unserved > OUTAGE_TOL_KW);
  if (rsv > 0 && held) {
    const h = holdSpinningReserve(rsv, demand, bat, batGfm, e, discharged, gen, genGfm, flows.genset_kw, genExcess, fuel);
    fuel = h.fuel_gal_next;
    held = h.held;
    if (h.commit_kw > 0) {
      // A commit happens only when the genset was idle, so flows.genset_kw was 0 and all load came from PV + BESS.
      const pl = placeReserveCommit(h.commit_kw, rsv, demand, pv_kw, pvUsed, discharged, e0, bat, batGfm, gen);
      e = pl.e_kwh_next;
      flows.genset_kw += h.commit_kw;
      flows.pv_used_kw = pl.pv_used_kw;
      flows.bess_discharge_kw = pl.discharge_kw;
      flows.bess_charge_kw = pl.charge_kw;
      flows.curtail_kw = pl.curtail_pv_kw + pl.dump_kw;
    }
  }
  const unservedCrit = unserved < critical_kw ? unserved : critical_kw;
  return {
    state_next: { e_kwh: e, fuel_gal: fuel }, flows, served_kw: critical_kw - unservedCrit, unserved_kw: unserved,
    reserve_kw: rsv * demand, reserve_held: held,
  };
}
