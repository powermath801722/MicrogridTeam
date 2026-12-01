// Climate parameters for the three bundled sample-site PV profiles. Owner: pv-resource-modeler.
//
// ORIGIN (honest labelling): these are NOT extracted from NSRDB or PVWatts. The monthly mean GHI values
// (kWh/m2/day) are approximate climatological figures recalled for each metro area (evidence status V:
// unverified, order-of-magnitude correct to ~10 %). Monthly clearness indices are derived from them and
// the extraterrestrial radiation at the site latitude (see generate.mjs). Ambient temperatures are
// approximate monthly means. Replace with real NSRDB/PVWatts pulls when an NREL key is available
// (the live path /api/pvwatts does exactly that, opt-in, REQ-ENG-03).
//
// `id` follows the naming fixed by ADR 0002 ('fl-tampa-tmy'). The "-tmy" suffix is a key convention only;
// the label and data_tier on every profile state that the series is a synthetic fallback.

export const PV_SITES = [
  {
    id: 'fl-tampa-tmy',
    place: 'Tampa FL',
    lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5,
    sample_site: 'bayview-clinic',
    seed: 2101,
    ghi_kwh_m2_day: [3.6, 4.4, 5.3, 6.2, 6.5, 5.9, 5.7, 5.5, 4.9, 4.5, 3.8, 3.3],
    t_amb_monthly_c: [16, 17, 19, 22, 25, 27, 28, 28, 27, 24, 20, 17],
    t_swing_c: 4,
  },
  {
    id: 'md-baltimore-tmy',
    place: 'Baltimore MD',
    lat_deg: 39.29, lon_deg: -76.61, utc_offset_h: -5,
    sample_site: 'harbor-school',
    seed: 2102,
    ghi_kwh_m2_day: [1.9, 2.7, 3.7, 4.9, 5.7, 6.2, 6.0, 5.3, 4.4, 3.2, 2.1, 1.7],
    t_amb_monthly_c: [1, 2, 7, 12, 18, 23, 26, 25, 21, 14, 8, 3],
    t_swing_c: 5,
  },
  {
    id: 'az-phoenix-tmy',
    place: 'Phoenix AZ',
    lat_deg: 33.45, lon_deg: -112.07, utc_offset_h: -7,
    sample_site: 'riverside-water',
    seed: 2103,
    ghi_kwh_m2_day: [3.4, 4.4, 5.8, 7.2, 8.0, 8.5, 7.7, 7.2, 6.3, 5.0, 3.8, 3.1],
    t_amb_monthly_c: [13, 15, 18, 23, 28, 33, 36, 35, 32, 25, 17, 12],
    t_swing_c: 8,
  },
];
