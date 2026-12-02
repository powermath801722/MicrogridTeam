// tariff.js: v1 bill engine (TOU energy, monthly facility + on-peak demand, fixed charge, export credit).
// Owner: tariff-incentive-analyst (Elena). Contract: app/docs/adr/0002-contracts.md §1.3, §3.5.
// Sources: docs/07 §7.5–7.6 [S25 H] (URDB-style schema), [S52 H] (net billing at avoided cost);
//          docs/artifacts/sample-tariff.json (file format, adopted verbatim). REQ-ECO-02, REQ-ENG-10.
//
// Rules encoded here:
//   - Hours are classified in local standard time, hour-beginning, from the Calendar passed in (never built here).
//   - Energy periods: first match wins in array order; exactly one period is {default: true} and matches every hour.
//   - Demand is billed PER BILLING MONTH on that month's peak grid import (facility: all hours; on-peak: hours whose
//     period id is in demand.on_peak_period_ids). Never the annual peak (docs/07 §7.6).
//   - Export: 'net_metering' credits exports at the retail TOU rate of the export hour, capped at that month's energy
//     charge with any excess carried forward within the billing year and forfeited at year end (v1 assumption, 'user';
//     real NEM true-up rules vary by utility). 'net_billing' credits exports at export.rate_kwh (avoided cost) [S52 H],
//     uncapped. 'none' credits nothing.
//   - No escalation here (finance.js escalates). Holidays are not modelled (treated as weekdays).
// Pure and deterministic: no Date, no randomness, no I/O, no rounding.

import { EngineError, vErr } from './errors.js';

export const EXPORT_MODES = Object.freeze(['net_metering', 'net_billing', 'none']);
export const TARIFF_SCHEMA_VERSION = 'tariff/1';
const HOURS = 8760;
const MODULE = 'tariff';

function w(code, severity, message, result_key) {
  const o = { code, severity, module: MODULE, message };
  if (result_key) o.result_key = result_key;
  return o;
}

function ve(code, path, message, extra) {
  return vErr(code, path, message, extra);
}

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function checkIntList(list, min, max, path, errors) {
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(ve('REQUIRED', path, `${path} must be a non-empty array of integers ${min}–${max}.`));
    return;
  }
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (!Number.isInteger(v) || v < min || v > max) {
      errors.push(ve('OUT_OF_RANGE', `${path}.${i}`, `${path}[${i}] must be an integer from ${min} to ${max}.`, { bound: { min, max }, value: v }));
      return;
    }
  }
}

function checkRate(x, path, errors, { required = true, max = 10000 } = {}) {
  if (x === undefined || x === null) {
    if (required) errors.push(ve('REQUIRED', path, `${path} is required (number ≥ 0).`));
    return;
  }
  if (!isNum(x)) {
    errors.push(ve('TYPE', path, `${path} must be a number.`, { value: x }));
    return;
  }
  if (x < 0 || x > max) errors.push(ve('OUT_OF_RANGE', path, `${path} must be between 0 and ${max}.`, { bound: { min: 0, max }, value: x }));
}

/**
 * Validate a tariff object in the docs/artifacts/sample-tariff.json format (ADR §1.3).
 * Returns { ok: true } or { ok: false, errors: ValidationError[] }. Paths are prefixed 'site.tariff.'.
 */
export function validateTariff(tariff) {
  const P = 'site.tariff';
  const errors = [];
  if (!isObj(tariff)) return { ok: false, errors: [ve('TYPE', P, 'Tariff must be an object.')] };

  if (tariff.schema_version !== undefined && tariff.schema_version !== TARIFF_SCHEMA_VERSION) {
    errors.push(ve('CONSTRAINT', `${P}.schema_version`, `${P}.schema_version must be '${TARIFF_SCHEMA_VERSION}'.`, { value: tariff.schema_version }));
  }
  if (tariff.currency !== undefined && tariff.currency !== 'USD') {
    errors.push(ve('CONSTRAINT', `${P}.currency`, `${P}.currency must be 'USD' in v1.`, { value: tariff.currency }));
  }
  checkRate(tariff.fixed_monthly, `${P}.fixed_monthly`, errors, { max: 100000 });

  const periods = tariff.energy_periods;
  const ids = [];
  if (!Array.isArray(periods) || periods.length === 0) {
    errors.push(ve('REQUIRED', `${P}.energy_periods`, `${P}.energy_periods must be a non-empty array.`));
  } else {
    let defaults = 0;
    for (let i = 0; i < periods.length; i++) {
      const p = periods[i];
      const pp = `${P}.energy_periods.${i}`;
      if (!isObj(p)) {
        errors.push(ve('TYPE', pp, `${pp} must be an object.`));
        continue;
      }
      if (typeof p.id !== 'string' || !/^[a-z0-9_]{1,64}$/.test(p.id)) {
        errors.push(ve('CONSTRAINT', `${pp}.id`, `${pp}.id must match [a-z0-9_]{1,64}.`, { value: p.id }));
      } else if (ids.includes(p.id)) {
        errors.push(ve('CONSTRAINT', `${pp}.id`, `${pp}.id '${p.id}' is duplicated.`, { value: p.id }));
      } else {
        ids.push(p.id);
      }
      checkRate(p.rate_kwh, `${pp}.rate_kwh`, errors, { max: 10 });
      if (p.default === true) {
        defaults++;
      } else {
        checkIntList(p.months, 1, 12, `${pp}.months`, errors);
        checkIntList(p.hours, 0, 23, `${pp}.hours`, errors);
        if (p.weekdays_only !== undefined && typeof p.weekdays_only !== 'boolean') {
          errors.push(ve('TYPE', `${pp}.weekdays_only`, `${pp}.weekdays_only must be true or false.`, { value: p.weekdays_only }));
        }
      }
    }
    if (defaults !== 1) {
      errors.push(ve('CONSTRAINT', `${P}.energy_periods`, `${P}.energy_periods must contain exactly one period with default: true (found ${defaults}).`, { value: defaults }));
    }
  }

  const d = tariff.demand;
  if (!isObj(d)) {
    errors.push(ve('REQUIRED', `${P}.demand`, `${P}.demand is required (use rates of 0 for no demand charge).`));
  } else {
    checkRate(d.facility_rate_kw, `${P}.demand.facility_rate_kw`, errors, { max: 1000 });
    checkRate(d.on_peak_rate_kw, `${P}.demand.on_peak_rate_kw`, errors, { max: 1000 });
    if (!Array.isArray(d.on_peak_period_ids)) {
      errors.push(ve('REQUIRED', `${P}.demand.on_peak_period_ids`, `${P}.demand.on_peak_period_ids must be an array of energy period ids.`));
    } else {
      d.on_peak_period_ids.forEach((id, i) => {
        if (!ids.includes(id)) {
          errors.push(ve('CONSTRAINT', `${P}.demand.on_peak_period_ids.${i}`, `${P}.demand.on_peak_period_ids[${i}] '${id}' is not an energy period id.`, { value: id }));
        }
      });
    }
    if (d.ratchet !== undefined && d.ratchet !== null) {
      errors.push(ve('CONSTRAINT', `${P}.demand.ratchet`, `${P}.demand.ratchet must be null: demand ratchets are not modelled in v1.`, { value: d.ratchet }));
    }
  }

  const e = tariff.export;
  if (!isObj(e)) {
    errors.push(ve('REQUIRED', `${P}.export`, `${P}.export is required ({ mode: 'net_metering'|'net_billing'|'none' }).`));
  } else if (!EXPORT_MODES.includes(e.mode)) {
    errors.push(ve('CONSTRAINT', `${P}.export.mode`, `${P}.export.mode must be one of ${EXPORT_MODES.join(', ')}.`, { value: e.mode }));
  } else if (e.mode === 'net_billing') {
    checkRate(e.rate_kwh, `${P}.export.rate_kwh`, errors, { max: 10 });
  }

  if (tariff.escalation_pct_yr !== undefined) {
    if (!isNum(tariff.escalation_pct_yr) || tariff.escalation_pct_yr < -10 || tariff.escalation_pct_yr > 20) {
      errors.push(ve('OUT_OF_RANGE', `${P}.escalation_pct_yr`, `${P}.escalation_pct_yr must be a percent between -10 and 20.`, { bound: { min: -10, max: 20 }, value: tariff.escalation_pct_yr }));
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true };
}

function checkLen(arr, name) {
  if (!arr || arr.length !== HOURS) {
    throw new EngineError('LENGTH', name, `${name} must have ${HOURS} hourly values (got ${arr ? arr.length : 'none'}).`);
  }
}

function periodMatches(p, month, hour, isWeekday) {
  if (p.default === true) return true;
  if (p.weekdays_only === true && !isWeekday) return false;
  return p.months.includes(month) && p.hours.includes(hour);
}

/**
 * Classify every hour of the year into an energy period (ADR §3.5).
 * → { period_ids, period_of_hour: Uint8Array(8760), energy_rate_usd_per_kwh: Float64Array(8760), on_peak_mask: Uint8Array(8760) }
 */
export function buildRateIndex({ tariff, calendar }) {
  checkLen(calendar && calendar.month, 'calendar.month');
  checkLen(calendar.hour_of_day, 'calendar.hour_of_day');
  checkLen(calendar.is_weekday, 'calendar.is_weekday');
  const periods = tariff.energy_periods;
  if (periods.length > 255) throw new EngineError('CONSTRAINT', 'site.tariff.energy_periods', 'At most 255 energy periods.');
  const period_ids = periods.map((p) => p.id);
  const onPeakIds = (tariff.demand && tariff.demand.on_peak_period_ids) || [];
  const isOnPeak = periods.map((p) => (onPeakIds.includes(p.id) ? 1 : 0));
  const period_of_hour = new Uint8Array(HOURS);
  const energy_rate_usd_per_kwh = new Float64Array(HOURS);
  const on_peak_mask = new Uint8Array(HOURS);
  for (let h = 0; h < HOURS; h++) {
    const month = calendar.month[h];
    const hour = calendar.hour_of_day[h];
    const wk = calendar.is_weekday[h] === 1;
    let k = -1;
    for (let i = 0; i < periods.length; i++) {
      if (periodMatches(periods[i], month, hour, wk)) {
        k = i;
        break;
      }
    }
    if (k < 0) throw new EngineError('NO_PERIOD', 'site.tariff.energy_periods', `No energy period matches hour ${h}.`);
    period_of_hour[h] = k;
    energy_rate_usd_per_kwh[h] = periods[k].rate_kwh;
    on_peak_mask[h] = isOnPeak[k];
  }
  return { period_ids, period_of_hour, energy_rate_usd_per_kwh, on_peak_mask };
}

function monthBounds(calendar) {
  const msh = calendar.month_start_hour;
  if (msh && msh.length === 13 && msh[0] === 0 && msh[12] === HOURS) return msh;
  // Fallback: derive from calendar.month (contiguous months by construction).
  const b = new Int32Array(13);
  b[12] = HOURS;
  for (let m = 1; m <= 12; m++) {
    let h = 0;
    while (h < HOURS && calendar.month[h] < m) h++;
    b[m - 1] = h;
  }
  return b;
}

/**
 * Compute the 12 monthly bills and annual totals for one year of grid flows (ADR §3.5).
 * import_kw / export_kw: hourly average kW (= kWh in the hour), ≥ 0, length 8760.
 * Demand charges use each billing month's own peak import (REQ-ECO-02 AC2, REQ-ENG-10 AC4).
 */
export function computeBill({ tariff, calendar, rate_index, import_kw, export_kw }) {
  checkLen(import_kw, 'import_kw');
  const exp = export_kw || null;
  if (exp) checkLen(exp, 'export_kw');
  const ri = rate_index || buildRateIndex({ tariff, calendar });
  const bounds = monthBounds(calendar);
  const facilityRate = tariff.demand.facility_rate_kw;
  const onPeakRate = tariff.demand.on_peak_rate_kw;
  const mode = tariff.export.mode;
  const exportRate = mode === 'net_billing' ? tariff.export.rate_kwh : 0;
  const fixed = tariff.fixed_monthly;
  const warnings = [w('TARIFF_HOLIDAYS_NOT_MODELLED', 'info', 'Utility holidays are not modelled in v1; holidays are billed as weekdays.')];
  if (tariff.illustrative === true) {
    warnings.push(w('TARIFF_ILLUSTRATIVE', 'info', `Tariff '${tariff.name || 'unnamed'}' is illustrative, not a real utility rate. Replace it with the site's actual tariff.`));
  }

  const months = [];
  let carry = 0; // net-metering credit carried forward (USD)
  let exportedUncompensated = 0;
  let total = 0, energyT = 0, demandT = 0, fixedT = 0, creditT = 0;
  for (let m = 1; m <= 12; m++) {
    let energy = 0, facKw = 0, onKw = 0, retailExport = 0, exportKwh = 0;
    for (let h = bounds[m - 1]; h < bounds[m]; h++) {
      const imp = import_kw[h];
      const ex = exp ? exp[h] : 0;
      if (!Number.isFinite(imp) || !Number.isFinite(ex)) throw new EngineError('NON_FINITE', 'import_kw', `Non-finite grid flow at hour ${h}.`);
      if (imp < 0 || ex < 0) throw new EngineError('NEGATIVE_FLOW', 'import_kw', `Grid flows must be ≥ 0 (hour ${h}).`);
      const r = ri.energy_rate_usd_per_kwh[h];
      energy += imp * r;
      if (imp > facKw) facKw = imp;
      if (ri.on_peak_mask[h] === 1 && imp > onKw) onKw = imp;
      retailExport += ex * r;
      exportKwh += ex;
    }
    let credit = 0;
    if (mode === 'net_billing') {
      credit = exportKwh * exportRate;
    } else if (mode === 'net_metering') {
      const available = retailExport + carry;
      credit = Math.min(available, energy);
      carry = available - credit;
    } else if (exportKwh > 0) {
      exportedUncompensated += exportKwh;
    }
    const facUsd = facKw * facilityRate;
    const onUsd = onKw * onPeakRate;
    const tot = energy + fixed + facUsd + onUsd - credit;
    months.push({
      month: m,
      energy_usd: energy,
      fixed_usd: fixed,
      facility_demand_kw: facKw,
      facility_demand_usd: facUsd,
      on_peak_demand_kw: onKw,
      on_peak_demand_usd: onUsd,
      export_credit_usd: credit,
      total_usd: tot,
    });
    total += tot;
    energyT += energy;
    demandT += facUsd + onUsd;
    fixedT += fixed;
    creditT += credit;
  }
  if (mode === 'net_metering' && carry > 0) {
    warnings.push(w('NEM_EXCESS_FORFEITED', 'info', 'Net-metering credit above the year’s energy charges is not paid out (v1 assumption: excess forfeited at year end; confirm the utility’s true-up rule).', 'annual.export_credit_usd'));
  }
  if (mode === 'none' && exportedUncompensated > 0) {
    warnings.push(w('EXPORT_NOT_COMPENSATED', 'warn', 'The tariff has export mode "none" but the dispatch exported energy; it earns no credit. Set export_cap_kw = 0 to curtail it.', 'annual.export_kwh'));
  }
  return { months, total_usd: total, energy_usd: energyT, demand_usd: demandT, fixed_usd: fixedT, export_credit_usd: creditT, warnings };
}
