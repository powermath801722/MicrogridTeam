// Shared hand-built fixtures for QA tests. All plain numbers; no Quantities (modules below engine/index take plain numbers).
import { buildCalendar } from '../../src/engine/time.js';
import { buildRateIndex } from '../../src/engine/tariff.js';
import { makeBatteryParams } from '../../src/engine/battery.js';
import { makeGensetParams } from '../../src/engine/genset.js';

export const N = 8760;
export const CAL = buildCalendar({ year: 2025 });

/** Flat tariff used by the hand-calculated goldens: fixed $100/mo, $0.10/kWh any hour, facility demand $10/kW-month. */
export function flatTariff({ exportMode = 'net_billing', exportRate = 0.045 } = {}) {
  return {
    schema_version: 'tariff/1', name: 'QA flat tariff', illustrative: true, currency: 'USD',
    fixed_monthly: 100,
    energy_periods: [{ id: 'flat', rate_kwh: 0.10, default: true }],
    demand: { facility_rate_kw: 10, on_peak_rate_kw: 0, on_peak_period_ids: [], ratchet: null },
    export: { mode: exportMode, rate_kwh: exportRate },
    escalation_pct_yr: 0,
    time_basis: 'local standard time, hour-beginning',
  };
}
export const rateIndexFor = (tariff) => buildRateIndex({ tariff, calendar: CAL });

export function series(fn) {
  const a = new Float64Array(N);
  for (let h = 0; h < N; h++) a[h] = fn(h, CAL.hour_of_day[h]);
  return a;
}

export function battery(over = {}) {
  return makeBatteryParams({
    kwh_usable: 400, kwh_nameplate: 400, kw: 100, rte_ac: 1, soc_min: 0, soc_max: 1,
    resilience_soc_floor: null, aux_fraction: 0, soh: 1, ...over,
  });
}

export function genset(over = {}) {
  return makeGensetParams({
    rated_kw: 100, tank_gal: 500, fuel: 'diesel', f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068,
    min_load_ratio: 0.30, dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false,
    spinning_reserve_fraction: 0.10, test_hours_per_yr: 52, ...over,
  });
}

export const sum = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; };
export const max = (a) => { let m = -Infinity; for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i]; return m; };
