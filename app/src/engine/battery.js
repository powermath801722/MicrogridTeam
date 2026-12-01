// battery.js: BESS energy/power limits, split RTE, SOC window, no simultaneous charge/discharge,
// calendar + cycle degradation, replacement trigger.  Owner: storage-generation-modeler (Henrik).
// Contract: app/docs/adr/0002-contracts.md §3.3.  REQ-ENG-05, REQ-ENG-06.
// Pure and deterministic: no clock, no randomness, no rounding. Plain numbers in, plain numbers out.
//
// Sources: round-trip efficiency 0.88 AC-AC, range 0.80-0.92 [S38 H]; docs/04 §4.2 (SOC 0.10/1.00,
// aux 0.5 % of kWh, calendar 1.5 %/yr, cycle 0.0035 %/FEC) [S38 H], [S39 M]; FEC definition docs/04 §4.3 [S40 H].
//
// ---- Equations -------------------------------------------------------------------------------
//   eta_c = eta_d = sqrt(rte_ac)                          (computed once, per ADR §0.4.5)
//   capacity_kwh  = kwh_usable * soh                      (nameplate is NOT used for energy limits)
//   e_min = soc_min*capacity ; e_max = soc_max*capacity ; e_floor = max(e_min, resilience_floor*capacity)
//   discharge (request > 0):  d = min(request, kw, max(0, e - e_lim)*eta_d) ; e' = e - d/eta_d
//   charge    (request < 0):  c = min(-request, kw, max(0, e_max - e)/eta_c) ; e' = e + c*eta_c
//   loss_kwh = c*(1-eta_c)  or  d/eta_d - d                   ->  c - d = (e' - e) + loss   (AC energy balance)
//   RTE identity: charge X kWh (AC) then discharge everything -> X * eta_c * eta_d = X * rte_ac
//   soh' = max(0, soh - calendar_per_yr - cycle_per_fec * FEC_year)       (linear, REQ-ENG-06)
//
// ---- SOC semantics (ADR §3.3, decided there) -------------------------------------------------
//   Stored energy lives in [soc_min, soc_max] x (kwh_usable x soh). Result.hourly.soc = e / capacity.
//
// ---- soc_min decision (architect's open item) ------------------------------------------------
//   `kwh_usable` is, by schema definition (docs/04 §4.2, §4.5), the energy the buyer can use: the vendor's
//   own unreachable reserve / DoD limit is already excluded from it. The default soc_min = 0.10 is therefore
//   an OPERATOR reserve (a state-of-charge window the operator keeps for longevity and ride-through), applied
//   ON TOP of usable. It is deliberately kept: it errs on the conservative side (understates dispatchable
//   energy by 10 %, never overstates backup), and docs/04 §4.2 lists 0.10/1.00 as the default window.
//   If a quote's "usable" figure is already net of the operator's own reserve, the user sets soc_min = 0
//   (source 'user'). The default is labelled "operator reserve, not vendor reserve" in SOC_MIN_SEMANTICS.
import { EngineError } from './errors.js';

export const SOC_MIN_SEMANTICS = 'operator_reserve_on_top_of_vendor_usable';

function fail(code, path, message, details) {
  return new EngineError(code, path, message, details);
}

function requireFinite(x, path) {
  if (typeof x !== 'number' || !Number.isFinite(x)) {
    throw fail('NON_FINITE', path, `${path} must be a finite number`, { value: x });
  }
  return x;
}

/**
 * Build the per-year battery parameters. `soh` is the state of health of the year being simulated.
 * A battery is `present` only when kw > 0 and kwh_usable > 0 (kw = 0 means "no battery", usable/nameplate must be 0).
 */
export function makeBatteryParams({
  kwh_usable, kwh_nameplate, kw, rte_ac, soc_min, soc_max, resilience_soc_floor = null, aux_fraction, soh = 1,
}) {
  for (const [k, v] of [['kwh_usable', kwh_usable], ['kwh_nameplate', kwh_nameplate], ['kw', kw], ['rte_ac', rte_ac],
    ['soc_min', soc_min], ['soc_max', soc_max], ['aux_fraction', aux_fraction], ['soh', soh]]) {
    requireFinite(v, `design.bess.${k}`);
  }
  if (kwh_usable < 0 || kwh_nameplate < 0 || kw < 0) {
    throw fail('CONSTRAINT', 'design.bess', 'bess kwh_usable, kwh_nameplate and kw must be >= 0');
  }
  if (kwh_usable > kwh_nameplate) {
    throw fail('CONSTRAINT', 'design.bess.kwh_usable', 'bess kwh_usable must be <= kwh_nameplate (REQ-NEG-07)');
  }
  if (!(rte_ac > 0 && rte_ac <= 1)) {
    throw fail('CONSTRAINT', 'design.bess.rte_ac', 'bess rte_ac must be in (0, 1]');
  }
  if (!(soc_min >= 0 && soc_max <= 1 && soc_min <= soc_max)) {
    throw fail('CONSTRAINT', 'design.bess.soc_min', 'bess SOC bounds must satisfy 0 <= soc_min <= soc_max <= 1');
  }
  if (aux_fraction < 0) throw fail('CONSTRAINT', 'design.bess.aux_fraction', 'bess aux_fraction must be >= 0');
  if (!(soh >= 0 && soh <= 1)) throw fail('CONSTRAINT', 'design.bess.soh', 'bess soh must be in [0, 1]');
  let floor = null;
  if (resilience_soc_floor !== null && resilience_soc_floor !== undefined) {
    requireFinite(resilience_soc_floor, 'design.bess.resilience_soc_floor');
    if (!(resilience_soc_floor >= 0 && resilience_soc_floor <= soc_max)) {
      throw fail('CONSTRAINT', 'design.bess.resilience_soc_floor', 'bess resilience_soc_floor must be in [0, soc_max]');
    }
    floor = resilience_soc_floor;
  }

  const present = kw > 0 && kwh_usable > 0;
  const capacity_kwh = present ? kwh_usable * soh : 0;
  const eta = Math.sqrt(rte_ac); // once per run (ADR §0.4.5)
  const e_min_kwh = soc_min * capacity_kwh;
  const e_max_kwh = soc_max * capacity_kwh;
  const e_floor_kwh = floor === null ? e_min_kwh : Math.max(e_min_kwh, floor * capacity_kwh);
  return {
    capacity_kwh,
    kw: present ? kw : 0,
    eta_c: eta,
    eta_d: eta,
    e_min_kwh,
    e_max_kwh,
    e_floor_kwh,
    aux_kw: present ? aux_fraction * kwh_nameplate : 0, // constant AC draw while present; dispatcher adds it to demand
    present,
  };
}

/**
 * One hour. request_kw > 0: discharge request at the AC bus; < 0: charge request (AC); 0: idle.
 * Returns AC-side charge_kw / discharge_kw (never both > 0) and loss_kwh (conversion loss this hour).
 * allow_below_floor: outage hours may use the resilience reserve down to e_min.
 */
export function batteryStep(params, e_kwh, request_kw, { allow_below_floor = false } = {}) {
  requireFinite(e_kwh, 'battery.e_kwh');
  requireFinite(request_kw, 'battery.request_kw');
  if (!params.present || request_kw === 0) {
    return { e_kwh_next: e_kwh, charge_kw: 0, discharge_kw: 0, loss_kwh: 0 };
  }
  if (request_kw > 0) {
    const e_lim = allow_below_floor ? params.e_min_kwh : params.e_floor_kwh;
    const avail_ac = Math.max(0, e_kwh - e_lim) * params.eta_d;
    const d = Math.min(request_kw, params.kw, avail_ac);
    const drawn = d / params.eta_d; // stored energy removed
    return { e_kwh_next: e_kwh - drawn, charge_kw: 0, discharge_kw: d, loss_kwh: drawn - d };
  }
  const room_ac = Math.max(0, params.e_max_kwh - e_kwh) / params.eta_c;
  const c = Math.min(-request_kw, params.kw, room_ac);
  const stored = c * params.eta_c;
  return { e_kwh_next: e_kwh + stored, charge_kw: c, discharge_kw: 0, loss_kwh: c - stored };
}

/**
 * Full equivalent cycles in a year: FEC = (sum of AC discharge / eta_d) / nominal kwh_usable (docs/04 §4.3, [S40 H]).
 * Uses stored-energy throughput over the NEW usable capacity, so the FEC count does not depend on SOH feedback.
 */
export function equivalentFullCycles({ discharge_kwh_ac, eta_d, kwh_usable }) {
  requireFinite(discharge_kwh_ac, 'fec.discharge_kwh_ac');
  if (!(kwh_usable > 0) || !(eta_d > 0)) return 0;
  return discharge_kwh_ac / eta_d / kwh_usable;
}

/** Linear calendar + cycle fade for one project year (REQ-ENG-06). Never below 0. */
export function degradeBattery({ soh_prev, fec_year, calendar_per_yr, cycle_per_fec }) {
  requireFinite(soh_prev, 'degrade.soh_prev');
  requireFinite(fec_year, 'degrade.fec_year');
  requireFinite(calendar_per_yr, 'degrade.calendar_per_yr');
  requireFinite(cycle_per_fec, 'degrade.cycle_per_fec');
  if (fec_year < 0 || calendar_per_yr < 0 || cycle_per_fec < 0) {
    throw fail('CONSTRAINT', 'degrade', 'degradation inputs must be >= 0');
  }
  return { soh: Math.max(0, soh_prev - calendar_per_yr - cycle_per_fec * fec_year) };
}

/**
 * 1-based project years in which a replacement is triggered.
 * soh_by_year[i] = SOH at the END of year i+1 as returned by degradeBattery, BEFORE the caller resets it to 1
 * for a replacement (the caller resets after pushing). A year triggers when soh < replace_soh (strict).
 */
export function replacementYears({ soh_by_year, replace_soh }) {
  requireFinite(replace_soh, 'replace_soh');
  const years = [];
  for (let i = 0; i < soh_by_year.length; i += 1) {
    if (soh_by_year[i] < replace_soh) years.push(i + 1);
  }
  return years;
}
