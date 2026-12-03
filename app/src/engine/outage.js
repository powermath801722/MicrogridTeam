// outage.js: outage simulation from EVERY hour of the year, survival curve and unserved critical energy.
// Owner: load-resilience-analyst (Amara); handed to dispatch-optimization-engineer for V2-15 (v3) and v4. Contract: app/docs/adr/0002-contracts.md §3.7.
// Sources: docs/03 §3.3 [S19 H] (8,760-start method, survival curve d = 1..336), §3.5 [S36 H, S37 H] (caveat),
//          §3.6 (never start at 100 % SOC, finite fuel); docs/06 §6.3 (PV -> BESS -> genset); docs/01 (a grid-forming
//          source is required to island: PV-only cannot) [S04 H]; REQ-ENG-11, REQ-ENG-12, REQ-NEG-01, REQ-NEG-04.
//
// Hour model while islanded (critical load only; aux load of a present battery is served first as part of the demand):
//   1. PV serves demand directly (only if a grid-forming source exists, otherwise PV output is 0).
//   2. Battery discharges for the rest (batteryStep, allow_below_floor = true: the resilience SOC floor reserves energy
//      in grid-connected dispatch and is released during an outage; the SOC never goes below soc_min).
//   3. Genset covers the remainder (gensetStep, strategy LF|CC; minimum load and fuel inventory enforced by genset.js).
//   4. Surplus (PV surplus, or genset excess when the battery did not discharge) charges the battery; never in the same
//      hour as a discharge. Anything left is curtailed.
//   5. Spinning reserve (V2-15, Hana D-07; only when spinning_reserve_fraction r > 0): see holdSpinningReserve below;
//      a reserve-only genset's min-load output is placed by placeReserveCommit (v4: load, then BESS, then dumped).
// Unserved = demand left after steps 1-3; a start "survives d hours" iff unserved < 1e-9 kW AND the spinning reserve is
// held (step 5) in each of its first d hours. unserved_critical_hours_mean counts every failed hour (energy short OR
// reserve short); unserved_critical_kwh_* count energy only (a reserve-short hour with all load served adds 0 kWh).
//
// Deterministic and pure: no Date, no randomness, no I/O. Inputs are never mutated. No rounding.

import { EngineError } from './errors.js';
import { batteryStep } from './battery.js';
import { gensetStep } from './genset.js';

export const MAX_OUTAGE_H = 336;
export const OUTAGE_TOL_KW = 1e-9;
export const SPINNING_RESERVE_MAX = 0.5;
const N = 8760;

/**
 * Spinning-reserve rule for one islanded hour (V2-15, Hana D-07). Shared verbatim by simulateOutages and
 * dispatch.islandedStep, so both paths apply the identical rule. Called AFTER the hour's normal PV -> BESS -> genset
 * dispatch and only when r > 0 and the island is formed and fully served (an hour with unserved load fails anyway).
 *
 *   R  = r x demand                       (demand = critical load + battery aux on the island bus, kW)
 *   hG = rated_kw - (P_gen - excess)      if the genset is running, else 0. Excess (charging the BESS or dumped) is
 *                                         controllable, so only the kW actually serving load reduce genset headroom.
 *   hB = min(kw - discharge, (e_after - e_min) x eta_d), >= 0, grid-forming BESS only (the extra AC power it could
 *        still deliver for the rest of the hour). Charging power is NOT counted (PV is not a reserve source; genset
 *        excess is already in hG). PV never counts as reserve (docs/05 §5.5: "genset or BESS headroom").
 *   Held iff hG + hB >= R - 1e-9.
 *   If not held, the genset is not running, a grid-forming genset exists and rated + hB >= R: the genset is committed
 *   for reserve at its minimum stable load (LF request p_min; strategy-independent; fuel = min-load fuel). Where that
 *   output goes is decided by placeReserveCommit (v4; v3 dumped all of it). The reserve is then held iff the commit
 *   succeeds (tank can support the minimum-load hour). Otherwise the hour is NOT held and counts as unserved.
 *
 * Returns { held, commit_kw, fuel_used_gal, fuel_gal_next }. Pure.
 */
export function holdSpinningReserve(r, demand_kw, bat, batGfm, e_after_kwh, discharge_kw, gen, genGfm, gen_p_kw, gen_excess_kw, fuel_gal) {
  const R = r * demand_kw;
  let hB = 0;
  if (batGfm) {
    const pw = bat.kw - discharge_kw;
    const en = (e_after_kwh - bat.e_min_kwh) * bat.eta_d;
    hB = pw < en ? pw : en;
    if (hB < 0) hB = 0;
  }
  const hG = gen_p_kw > 0 ? gen.rated_kw - (gen_p_kw - gen_excess_kw) : 0;
  if (hG + hB >= R - OUTAGE_TOL_KW) return { held: true, commit_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel_gal };
  if (gen_p_kw > 0 || !genGfm || gen.rated_kw + hB < R - OUTAGE_TOL_KW) {
    return { held: false, commit_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel_gal };
  }
  const g = gensetStep(gen, fuel_gal, gen.p_min_kw > 0 ? gen.p_min_kw : Number.MIN_VALUE, 'LF');
  if (!(g.p_kw > 0)) return { held: false, commit_kw: 0, fuel_used_gal: 0, fuel_gal_next: fuel_gal };
  return { held: true, commit_kw: g.p_kw, fuel_used_gal: g.fuel_used_gal, fuel_gal_next: g.fuel_gal_next };
}

/**
 * v4: placement of a reserve-only genset commitment (P = commit_kw, from holdSpinningReserve). Shared verbatim by
 * simulateOutages and dispatch.islandedStep. Re-dispatches the hour from the PRE-hour battery energy e0_kwh:
 *   1. P serves load first, displacing battery discharge: x_d = min(discharge, P); the battery discharges d - x_d.
 *   2. Then it displaces PV serving load: x_pv = min(pv_used, P - x_d, M), M = max(0, rated - x_d + hB' - R), where
 *      hB' is the BESS headroom after step 1. The cap keeps hG + hB' >= R (PV is not reserve, so displacing PV must not
 *      eat the reserve the commit was made for); it binds only when rated is close to R.
 *   3. If the battery no longer discharges, the genset remainder P - x_d - x_pv, then PV surplus pv - pv_used', charge
 *      the grid-forming BESS within its power/SOC limits (batteryStep). Genset remainder not stored is dumped; PV not
 *      used or stored is curtailed.
 * Energy balance: pv + discharge' + P = demand + charge' + curtail_pv + dump. The battery only ever ends the hour
 * with MORE energy than the v3 rule left it (less discharge or more charge). Pure.
 * Returns { e_kwh_next, pv_used_kw, discharge_kw, charge_kw, gen_load_kw, curtail_pv_kw, dump_kw }.
 */
export function placeReserveCommit(commit_kw, r, demand_kw, pv_kw, pv_used_kw, discharge_kw, e0_kwh, bat, batGfm, gen) {
  const R = r * demand_kw;
  let p = commit_kw;
  const xd = discharge_kw < p ? discharge_kw : p;
  p -= xd;
  let e = e0_kwh;
  let dis = 0;
  if (batGfm && discharge_kw - xd > 0) {
    const b = batteryStep(bat, e0_kwh, discharge_kw - xd, { allow_below_floor: true });
    e = b.e_kwh_next;
    dis = b.discharge_kw;
  }
  let hB = 0;
  if (batGfm) {
    const pw = bat.kw - dis;
    const en = (e - bat.e_min_kwh) * bat.eta_d;
    hB = pw < en ? pw : en;
    if (hB < 0) hB = 0;
  }
  let M = gen.rated_kw - xd + hB - R;
  if (M < 0) M = 0;
  let xpv = pv_used_kw < p ? pv_used_kw : p;
  if (xpv > M) xpv = M;
  p -= xpv;
  const pvUsed = pv_used_kw - xpv;
  const pvSurplus = pv_kw - pvUsed;
  let charge = 0, genCharge = 0;
  if (batGfm && dis === 0 && p + pvSurplus > 0) {
    const b = batteryStep(bat, e, -(p + pvSurplus));
    e = b.e_kwh_next;
    charge = b.charge_kw;
    genCharge = charge < p ? charge : p;
  }
  return {
    e_kwh_next: e, pv_used_kw: pvUsed, discharge_kw: dis, charge_kw: charge, gen_load_kw: xd + xpv,
    curtail_pv_kw: pvSurplus - (charge - genCharge), dump_kw: p - genCharge,
  };
}

/** Effective reserve fraction: 0 when absent/invalid; throws outside [0, SPINNING_RESERVE_MAX]. */
export function reserveFraction(r) {
  if (r === undefined || r === null) return 0;
  if (typeof r !== 'number' || !Number.isFinite(r) || r < 0 || r > SPINNING_RESERVE_MAX) {
    throw new EngineError('OUT_OF_RANGE', 'assumptions.genset.spinning_reserve_fraction',
      `spinning_reserve_fraction must be a number from 0 to ${SPINNING_RESERVE_MAX}.`, { value: r });
  }
  return r;
}

function engineError(code, path, message, details) {
  return new EngineError(code, path, message, details);
}

function checkSeries(a, name) {
  if (a === null || a === undefined || typeof a.length !== 'number' || a.length !== N) {
    throw engineError('LENGTH', name, `${name} must have exactly ${N} values.`, { got: a && a.length });
  }
}

/**
 * Simulate an outage starting at each of the 8,760 hours (wrapping into January).
 * Extra optional output keys beyond ADR §3.7 (additive): `grid_forming` (boolean), `survived_h_by_start` (Int32Array of length 8760).
 */
export function simulateOutages({
  pv_ac_kw, critical_kw, e_start_kwh, fuel_start_gal, battery, genset, strategy,
  duration_h, max_duration_h = MAX_OUTAGE_H, spinning_reserve_fraction = 0,
}) {
  checkSeries(pv_ac_kw, 'pv_ac_kw');
  checkSeries(critical_kw, 'critical_kw');
  checkSeries(e_start_kwh, 'e_start_kwh');
  checkSeries(fuel_start_gal, 'fuel_start_gal');
  if (!Number.isInteger(duration_h) || duration_h < 1 || duration_h > MAX_OUTAGE_H) {
    throw engineError('OUT_OF_RANGE', 'site.resilience_goal.duration_h', `duration_h must be an integer from 1 to ${MAX_OUTAGE_H}.`, { value: duration_h });
  }
  if (!Number.isInteger(max_duration_h) || max_duration_h < duration_h || max_duration_h > MAX_OUTAGE_H) {
    throw engineError('OUT_OF_RANGE', 'max_duration_h', `max_duration_h must be an integer from duration_h (${duration_h}) to ${MAX_OUTAGE_H}.`, { value: max_duration_h });
  }
  const strat = strategy === 'CC' ? 'CC' : 'LF';
  // V2-15: module default 0 (no reserve) keeps direct callers unchanged; runAnalysis passes the resolved assumption.
  const rsv = reserveFraction(spinning_reserve_fraction);

  const bat = battery && battery.present ? battery : null;
  const gen = genset && genset.present ? genset : null;
  // Grid-forming battery = present && kw > 0 && grid_forming !== false (Grace F-04; identical to dispatch.islandedStep).
  const batGfm = !!(bat && bat.kw > 0 && bat.grid_forming !== false);
  const genGfm = !!(gen && gen.rated_kw > 0);
  const gridForming = batGfm || genGfm; // topology rule (docs/01)
  const auxKw = bat ? bat.aux_kw : 0;
  const D = duration_h;
  const maxD = max_duration_h;

  const warnings = [];
  if (!gridForming) {
    let pvSum = 0;
    for (let h = 0; h < N; h++) pvSum += pv_ac_kw[h];
    if (pvSum > 0) {
      warnings.push({
        code: 'ISLAND_NO_GRID_FORMING', severity: 'warn', module: 'outage',
        message: 'PV cannot island without a grid-forming source (battery inverter or genset); islanded PV output is 0 and critical load is unserved.',
        result_key: 'outage.fraction_survived',
      });
    }
  }

  const survivedH = new Int32Array(N);
  const unservedKwh = new Float64Array(N);
  let sumUnservedKwh = 0;
  let sumUnservedHours = 0;
  let sumFuel = 0;
  let maxFuel = 0;

  for (let s = 0; s < N; s++) {
    let e = bat ? e_start_kwh[s] : 0;
    let fuel = gen ? fuel_start_gal[s] : 0;
    const fuel0 = fuel;
    let fail = -1;
    let uKwh = 0;
    let uHours = 0;
    let fuelUsed = 0;

    for (let k = 0; k < maxD; k++) {
      if (k >= D && fail >= 0) break;
      let idx = s + k;
      if (idx >= N) idx -= N; // year-end wrap into January (max_duration_h <= 336 < 8760)

      const crit = critical_kw[idx];
      let unserved;
      let reserveShort = false;
      if (!gridForming) {
        unserved = crit; // nothing can form the island: PV is not counted
      } else {
        const pv = pv_ac_kw[idx];
        const demand = crit + auxKw;
        const pvUsed = pv < demand ? pv : demand;
        let need = demand - pvUsed;
        let discharged = 0, genP = 0, genExcess = 0;
        const e0 = e;
        if (need > 0) {
          if (batGfm) {
            const r = batteryStep(bat, e, need, { allow_below_floor: true });
            e = r.e_kwh_next;
            discharged = r.discharge_kw;
            need -= discharged;
          }
          if (need > OUTAGE_TOL_KW && genGfm) {
            const g = gensetStep(gen, fuel, need, strat);
            fuel = g.fuel_gal_next;
            need -= g.p_kw;
            genP = g.p_kw;
            genExcess = g.excess_kw;
            if (discharged === 0 && batGfm && g.excess_kw > 0) {
              e = batteryStep(bat, e, -g.excess_kw).e_kwh_next;
            }
          }
          unserved = need > 0 ? need : 0;
        } else {
          unserved = 0;
          const surplus = pv - pvUsed;
          if (surplus > 0 && batGfm) e = batteryStep(bat, e, -surplus).e_kwh_next;
        }
        if (rsv > 0 && unserved <= OUTAGE_TOL_KW) {
          const h = holdSpinningReserve(rsv, demand, bat, batGfm, e, discharged, gen, genGfm, genP, genExcess, fuel);
          fuel = h.fuel_gal_next;
          if (!h.held) reserveShort = true;
          if (h.commit_kw > 0) {
            e = placeReserveCommit(h.commit_kw, rsv, demand, pv, pvUsed, discharged, e0, bat, batGfm, gen).e_kwh_next;
          }
        }
      }

      if (unserved > OUTAGE_TOL_KW || reserveShort) {
        if (fail < 0) fail = k;
        if (k < D) { if (unserved > OUTAGE_TOL_KW) uKwh += unserved; uHours++; }
      }
      if (k === D - 1) fuelUsed = fuel0 - fuel;
    }

    survivedH[s] = fail < 0 ? maxD : fail;
    unservedKwh[s] = uKwh;
    sumUnservedKwh += uKwh;
    sumUnservedHours += uHours;
    sumFuel += fuelUsed;
    if (fuelUsed > maxFuel) maxFuel = fuelUsed;
  }

  // Survival curve: P(survive >= d), d = 1..maxD (monotone non-increasing by construction).
  const hist = new Int32Array(maxD + 2);
  for (let s = 0; s < N; s++) hist[survivedH[s]]++;
  const survival = new Array(maxD);
  let ge = 0;
  for (let d = maxD; d >= 1; d--) {
    ge += hist[d];
    survival[d - 1] = ge / N;
  }

  // Worst start: fewest survived hours; ties -> most unserved energy over duration_h; then earliest hour.
  let worst = 0;
  for (let s = 1; s < N; s++) {
    if (survivedH[s] < survivedH[worst] || (survivedH[s] === survivedH[worst] && unservedKwh[s] > unservedKwh[worst])) worst = s;
  }
  let maxUnserved = 0;
  for (let s = 0; s < N; s++) if (unservedKwh[s] > maxUnserved) maxUnserved = unservedKwh[s];

  return {
    starts_evaluated: N,
    duration_h: D,
    fraction_survived: survival[D - 1],
    worst_start_hour: worst,
    worst_survived_h: survivedH[worst],
    survival_by_duration: survival,
    unserved_critical_kwh_mean: sumUnservedKwh / N,
    unserved_critical_kwh_worst: maxUnserved,
    unserved_critical_hours_mean: sumUnservedHours / N,
    fuel_used_gal_mean: sumFuel / N,
    fuel_used_gal_max: maxFuel,
    warnings,
    grid_forming: gridForming,
    survived_h_by_start: survivedH,
    spinning_reserve_fraction: rsv,
  };
}
