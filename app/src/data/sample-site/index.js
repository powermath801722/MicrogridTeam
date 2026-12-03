// sample-site/index.js: the four built-in sample sites (three SYNTHETIC, one MODELLED-from-public-data) (REQ-DAT-03, ADR 0002 section 5.2).
// Owner: data-schema-engineer (Sam).
//   bayview-clinic   docs/artifacts load/tariff/notes (generated once into bayview-clinic.js)
//   harbor-school    generate.js, mulberry32 seed 101
//   riverside-water  generate.js, mulberry32 seed 202
//   tampa-outpatient-real  NREL ComStock 2018 [S57] load + real TECO GSD Jan 2026 tariff [S58] (appended 4th; Study.jsx defaults to SAMPLE_SITES[0])
// Each call returns fresh deep copies, so callers may mutate or freeze them.

import { EngineError } from '../../engine/errors.js';
import { SCHEMA_VERSIONS, importTariffFile } from '../../engine/schema.js';
import { makeDefaultDesign, makeDefaultAssumptions } from '../defaults.js';
import { BAYVIEW_SITE_TENTHS, BAYVIEW_CRITICAL_TENTHS, decodeTenths } from './bayview-clinic.js';
import { generateSchool, generateWaterPlant, SEED_SCHOOL, SEED_WATER } from './generate.js';
import { SAMPLE_TARIFF_FILE } from './tariff.js';
import { TECO_GSD_TARIFF_FILE } from './tariff-teco-gsd.js';
import { TAMPA_REAL_SITE_HUNDREDTHS, TAMPA_REAL_CRITICAL_HUNDREDTHS, decodeHundredths } from './tampa-outpatient-real.js';

export const TAMPA_REAL_LABEL = 'Tampa outpatient clinic: real public data (NREL ComStock 2018 + Tampa Electric GSD 2026)';
/** Full provenance text for the real-data sample (site.load.source_label is capped at 200 chars). */
export const TAMPA_REAL_PROVENANCE = Object.freeze({
  load: 'NREL ComStock End-Use Load Profiles, Hillsborough County outpatient aggregate, actual 2018 weather, scaled to 40,000 sq ft [S57] (H). Modelled, not metered.',
  critical: 'Critical share of each end use is a user assumption [user] (V); replace with metered critical-panel data.',
  tariff: 'Tampa Electric schedule GSD, January 2026 rates [S58] (H), tariff index [S59]; net-metering export rule (V).',
});

export const SAMPLE_SITES = Object.freeze([
  Object.freeze({ id: 'bayview-clinic', label: 'Bayview Community Health Center (synthetic sample)', description: 'Outpatient clinic and county hurricane resilience hub, Tampa FL. Existing 150 kW emergency-only diesel genset. 72 h resilience goal.', building_type: 'clinic', synthetic: true }),
  Object.freeze({ id: 'harbor-school', label: 'Harbor School (synthetic sample)', description: 'K-12 school, Baltimore MD: weekday daytime load with a summer dip. No existing genset.', building_type: 'school', synthetic: true }),
  Object.freeze({ id: 'riverside-water', label: 'Riverside Water Treatment Plant (synthetic sample)', description: 'Water-treatment plant, Phoenix AZ: flat 24/7 base load with pumping peaks. Existing 400 kW emergency-only diesel genset.', building_type: 'water_treatment', synthetic: true }),
  Object.freeze({ id: 'tampa-outpatient-real', label: TAMPA_REAL_LABEL, description: 'Outpatient clinic, Tampa FL, 40,000 sq ft. Load: NREL ComStock Hillsborough County outpatient, actual 2018 weather, modelled not metered [S57]. Tariff: real Tampa Electric GSD, January 2026 [S58]. Critical split is a user assumption (V). Existing 150 kW emergency-only diesel genset. 72 h goal.', building_type: 'clinic', synthetic: true }),
]);

const GOAL_FRACTION = 0.9;

function baseSite(meta, load, critical) {
  const { tariff } = importTariffFile(JSON.parse(JSON.stringify(meta.tariff_file || SAMPLE_TARIFF_FILE)));
  return {
    schema_version: SCHEMA_VERSIONS.site,
    id: meta.id,
    name: meta.name,
    synthetic: true,
    location: meta.location,
    building: meta.building,
    roof_area_m2: meta.roof_area_m2,
    carport_spaces: meta.carport_spaces,
    load: { tier: meta.tier || 'synthetic', year: meta.year || 2025, source_label: meta.source_label, hourly_kw: load },
    critical: { mode: 'series', percent: null, flat_kw: null, hourly_kw: critical },
    tariff,
    existing_genset: meta.existing_genset,
    resilience_goal: { duration_h: meta.duration_h, min_fraction_survived: GOAL_FRACTION },
    pv: { profile_id: meta.pv_profile_id, profile: null, live_requested: false },
  };
}

function assumptions() {
  const a = makeDefaultAssumptions();
  // Site notes: construction starts Q2 2027, solar placed in service by 2027-12-31. FEOC stays unchecked (REQ-ECO-04 AC1).
  a.itc.begin_construction = '2027-04-01';
  a.itc.placed_in_service = '2027-12-15';
  // Clinic, school and water plant are likely tax-exempt owners (elective pay): no income-tax shield (per economics-finance-analyst).
  a.tax_status = 'tax_exempt';
  a.tax_rate = { ...a.tax_rate, value: 0, note: 'Sample sites: tax-exempt owner assumed (user assumption). Not tax advice.' };
  return a;
}

const BUILDERS = {
  'bayview-clinic'() {
    const site = baseSite({
      id: 'bayview-clinic', name: 'Bayview Community Health Center (synthetic sample)',
      location: { lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, egrid_subregion: 'FRCC' },
      building: { type: 'clinic', floor_area_m2: 3716 }, roof_area_m2: 2600, carport_spaces: 60,
      source_label: 'docs/artifacts/sample-site-load-8760.csv (synthetic, seed 21)',
      existing_genset: { rated_kw: 150, tank_gal: 500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2009 },
      duration_h: 72, pv_profile_id: 'fl-tampa-tmy',
    }, decodeTenths(BAYVIEW_SITE_TENTHS), decodeTenths(BAYVIEW_CRITICAL_TENTHS));
    const design = makeDefaultDesign();
    design.pv.kwdc = 400;
    Object.assign(design.bess, { kw: 250, kwh_usable: 1000, kwh_nameplate: 1100 });
    Object.assign(design.genset, { source: 'existing', rated_kw: 150, tank_gal: 500, fuel: 'diesel' });
    return { site, design, assumptions: assumptions() };
  },
  'tampa-outpatient-real'() {
    const site = baseSite({
      id: 'tampa-outpatient-real', name: TAMPA_REAL_LABEL, year: 2018, tariff_file: TECO_GSD_TARIFF_FILE,
      location: { lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, egrid_subregion: 'FRCC' },
      building: { type: 'clinic', floor_area_m2: 3716 }, roof_area_m2: 2600, carport_spaces: 60,
      tier: 'modelled',
      source_label: 'Modelled from NREL public data (ComStock) [S57], not metered; TECO GSD Jan 2026 [S58]; critical split user/V',
      existing_genset: { rated_kw: 150, tank_gal: 500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2009 },
      duration_h: 72, pv_profile_id: 'fl-tampa-tmy',
    }, decodeHundredths(TAMPA_REAL_SITE_HUNDREDTHS), decodeHundredths(TAMPA_REAL_CRITICAL_HUNDREDTHS));
    const design = makeDefaultDesign();
    design.pv.kwdc = 400;
    Object.assign(design.bess, { kw: 250, kwh_usable: 1000, kwh_nameplate: 1100 });
    Object.assign(design.genset, { source: 'existing', rated_kw: 150, tank_gal: 500, fuel: 'diesel' });
    return { site, design, assumptions: assumptions() };
  },
  'harbor-school'() {
    const g = generateSchool();
    const site = baseSite({
      id: 'harbor-school', name: 'Harbor School (synthetic sample)',
      location: { lat_deg: 39.29, lon_deg: -76.61, utc_offset_h: -5, egrid_subregion: 'RFCE' },
      building: { type: 'school', floor_area_m2: 7432 }, roof_area_m2: 5200, carport_spaces: 80,
      source_label: `src/data/sample-site/generate.js (synthetic, mulberry32 seed ${SEED_SCHOOL})`,
      existing_genset: null, duration_h: 48, pv_profile_id: 'md-baltimore-tmy',
    }, g.site_kw, g.critical_kw);
    const design = makeDefaultDesign();
    design.pv.kwdc = 450;
    Object.assign(design.bess, { kw: 200, kwh_usable: 800, kwh_nameplate: 880 });
    return { site, design, assumptions: assumptions() };
  },
  'riverside-water'() {
    const g = generateWaterPlant();
    const site = baseSite({
      id: 'riverside-water', name: 'Riverside Water Treatment Plant (synthetic sample)',
      location: { lat_deg: 33.45, lon_deg: -112.07, utc_offset_h: -7, egrid_subregion: 'AZNM' },
      building: { type: 'water_treatment', floor_area_m2: 2800 }, roof_area_m2: 1800, carport_spaces: 0,
      source_label: `src/data/sample-site/generate.js (synthetic, mulberry32 seed ${SEED_WATER})`,
      existing_genset: { rated_kw: 400, tank_gal: 1500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2012 },
      duration_h: 96, pv_profile_id: 'az-phoenix-tmy',
    }, g.site_kw, g.critical_kw);
    const design = makeDefaultDesign();
    design.pv.kwdc = 300;
    Object.assign(design.bess, { kw: 300, kwh_usable: 1200, kwh_nameplate: 1320 });
    Object.assign(design.genset, { source: 'existing', rated_kw: 400, tank_gal: 1500, fuel: 'diesel' });
    return { site, design, assumptions: assumptions() };
  },
};

/** Full, valid { site, design, assumptions } for a built-in sample. Throws EngineError('UNKNOWN_SAMPLE'). */
export function loadSampleSite(id) {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDERS, id)) {
    throw new EngineError('UNKNOWN_SAMPLE', 'site.id', `Unknown sample site: ${String(id).slice(0, 64)}`);
  }
  return BUILDERS[id]();
}
