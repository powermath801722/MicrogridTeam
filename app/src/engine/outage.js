// outage.js: outage simulation from EVERY hour of the year, survival curve and unserved critical energy.
// Owner: load-resilience-analyst (Amara). Contract: app/docs/adr/0002-contracts.md §3.7.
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
// Unserved = demand left after steps 1-3; a start "survives d hours" iff unserved < 1e-9 kW in each of its first d hours.
//
// Deterministic and pure: no Date, no randomness, no I/O. Inputs are never mutated. No rounding.

import { EngineError } from './errors.js';
import { batteryStep } from './battery.js';
import { gensetStep } from './genset.js';

export const MAX_OUTAGE_H = 336;
export const OUTAGE_TOL_KW = 1e-9;
const N = 8760;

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
  duration_h, max_duration_h = MAX_OUTAGE_H,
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
      if (!gridForming) {
        unserved = crit; // nothing can form the island: PV is not counted
      } else {
        const pv = pv_ac_kw[idx];
        const demand = crit + auxKw;
        const pvUsed = pv < demand ? pv : demand;
        let need = demand - pvUsed;
        if (need > 0) {
          let discharged = 0;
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
      }

      if (unserved > OUTAGE_TOL_KW) {
        if (fail < 0) fail = k;
        if (k < D) { uKwh += unserved; uHours++; }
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
  };
}
