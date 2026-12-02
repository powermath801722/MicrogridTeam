// tariff-teco-gsd.js: REAL public tariff, Tampa Electric schedule GSD, January 2026 rates [S58] (H), sheet index [S59].
// Copied from docs/artifacts/real/teco-gsd-jan2026-tariff.json (the sample-tariff.json format; "_note"/"_comment" prose
// and the "components" breakdown are kept in that JSON; the sums below are asserted equal to it in tests).
// Energy rate 0.04403 excludes the 1.035 c/kWh storm surcharge that ends Aug 2026 [S58]; projects are modelled from 2027.
// Export rule (net metering, FAC 25-6.065) is status V: confirm with TECO. Hourly demand slightly understates the 30-min billing demand.
// illustrative:false because these are real published rates (the default for a tariff file is illustrative:true).

export const TECO_GSD_TARIFF_FILE = Object.freeze({
  name: 'Tampa Electric GSD (January 2026)',
  illustrative: false,
  currency: 'USD',
  fixed_monthly: 34.07,
  energy_periods: [{ id: 'all_hours', rate_kwh: 0.04403, default: true }],
  demand: { facility_rate_kw: 23.74, on_peak_rate_kw: 0, on_peak_period_ids: [], ratchet: null },
  export: { mode: 'net_metering', rate_kwh: 0.04403 },
  escalation_pct_yr: 2.5,
  time_basis: 'local standard time, hour-beginning',
});
