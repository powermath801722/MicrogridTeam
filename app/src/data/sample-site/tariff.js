// tariff.js (sample-site): the illustrative tariff shared by all three sample sites.
// Source: docs/artifacts/sample-tariff.json, copied verbatim (escalation stays in percent, as in the file;
// importTariffFile() in schema.js converts it once). ILLUSTRATIVE, not any real utility's rate.

export const SAMPLE_TARIFF_FILE = Object.freeze({
  name: 'Illustrative GS-2 TOU (Florida-like)',
  currency: 'USD',
  fixed_monthly: 85.0,
  energy_periods: [
    { id: 'on_peak', rate_kwh: 0.165, months: [4, 5, 6, 7, 8, 9, 10], weekdays_only: true, hours: [12, 13, 14, 15, 16, 17, 18, 19, 20] },
    { id: 'on_peak_winter', rate_kwh: 0.15, months: [1, 2, 3, 11, 12], weekdays_only: true, hours: [6, 7, 8, 9, 18, 19, 20, 21] },
    { id: 'off_peak', rate_kwh: 0.082, default: true },
  ],
  demand: { facility_rate_kw: 9.5, on_peak_rate_kw: 7.25, on_peak_period_ids: ['on_peak', 'on_peak_winter'], ratchet: null },
  export: { mode: 'net_billing', rate_kwh: 0.045 },
  escalation_pct_yr: 2.5,
  time_basis: 'local standard time, hour-beginning',
});
