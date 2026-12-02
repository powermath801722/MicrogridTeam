// emissions.js: grid (location-based and avoided) and on-site genset emissions, year 1.
// Owner: tariff-incentive-analyst (Elena), assigned by ADR 0002 §3.9 / §10. REQ-ECO-07, REQ-ECO-08, REQ-NEG-11.
// Sources: docs/09 §9.1–9.4; eGRID2023 subregion total-output and non-baseload CO2e rates [S31 H];
//          diesel 10.2 kg CO2/gal [S56 H]; GHG Protocol Scope 2 location- vs market-based [S33 H].
//
// Method (v1):
//   location_based  = grid import kWh × eGRID total-output factor (Scope 2 location-based; exports do not offset it).
//   avoided         = (import_before − import_after + export) kWh × eGRID non-baseload factor. Labelled 'Estimated
//                     avoided (eGRID non-baseload)'; null/'not available' when the table has no non-baseload value.
//                     It is NEVER replaced by the total-output (average) factor (REQ-ECO-07 AC5).
//   onsite_before   = baseline genset fuel gal (existing genset test runs etc.) × kg CO2/gal.
//   onsite_after    = project genset fuel gal (incl. scheduled test runs and any grid-connected runs) × kg CO2/gal.
//   onsite_delta    = onsite_after − onsite_before (may be negative).
//   net_reduction   = avoided − onsite_delta (null when avoided unavailable). Wave-4 Ruth F-5: netting against the
//                     baseline means a do-nothing design (same genset, same fuel) has net_reduction 0, not negative.
//   onsite_combustion_kg_co2 is kept equal to onsite_after for compatibility (charts/copy read it).
// eGRID table: the single source of truth is src/data/egrid2023.json. It is loaded here with an import attribute
// (`with { type: 'json' }`), which plain Node 22 requires and Vite 7 / Rollup 4 accept (Hana D-01 / Ruth F-12), and
// re-exported as EGRID2023 so no other engine module needs a JSON import.
// Units: lb/MWh × 0.45359237 kg/lb ÷ 1000 kWh/MWh = kg/kWh. No rounding here.
// Banned claims (docs/09 §9.3): every exported label is scanned with src/content/banned.js before use.

import { EngineError } from './errors.js';
import { scanBanned } from '../content/banned.js';
import EGRID2023_JSON from '../data/egrid2023.json' with { type: 'json' };

/** The bundled eGRID2023 table [S31 H]. Import this instead of the JSON file (plain-Node safe). */
export const EGRID2023 = EGRID2023_JSON;

export const KG_PER_LB = 0.45359237; // exact by definition (international avoirdupois pound)
export const KWH_PER_MWH = 1000;
export const DEFAULT_DIESEL_KG_CO2_PER_GAL = 10.2; // [S56 H]

export const EMISSIONS_LABELS = Object.freeze({
  location_based: 'Location-based (eGRID total output)',
  avoided: 'Estimated avoided (eGRID non-baseload)',
  avoided_not_available: 'not available',
  onsite_combustion: 'On-site generator combustion (fuel-based, includes test runs)',
  onsite_delta: 'Change in on-site generator combustion versus the existing site (fuel-based, includes test runs)',
  net_reduction: 'Estimated net reduction (avoided grid emissions minus the change in on-site combustion)',
  market_based_note: 'Market-based Scope 2 (renewable energy certificates) is not modelled.',
});

/** lb/MWh → kg/kWh. */
export function lbPerMwhToKgPerKwh(lb_per_mwh) {
  return (lb_per_mwh * KG_PER_LB) / KWH_PER_MWH;
}

/** gallons of diesel → kg CO2. */
export function galToKgCo2(gal, kg_co2_per_gal = DEFAULT_DIESEL_KG_CO2_PER_GAL) {
  return gal * kg_co2_per_gal;
}

/** Throws EngineError('BANNED_CLAIM') if any label contains a banned phrase or the avoided label
 *  does not name the non-baseload method (REQ-ECO-08 AC2, REQ-NEG-11). Returns true otherwise. */
export function assertLabelsClean(labels = EMISSIONS_LABELS) {
  const keys = Object.keys(labels);
  for (let i = 0; i < keys.length; i++) {
    const hits = scanBanned(labels[keys[i]]);
    if (hits.length) throw new EngineError('BANNED_CLAIM', `emissions.labels.${keys[i]}`, `Emissions label contains banned phrase(s): ${hits.join(', ')}.`);
  }
  if (!/non-baseload/i.test(labels.avoided)) {
    throw new EngineError('BANNED_CLAIM', 'emissions.labels.avoided', 'The avoided-emissions label must name the non-baseload method.');
  }
  return true;
}

function finiteNonNeg(x, path) {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) {
    throw new EngineError('CONSTRAINT', path, `${path} must be a finite number ≥ 0 (got ${String(x)}).`);
  }
}

/**
 * ADR §3.9. Returns Result.emissions (§4).
 * Arguments (all kWh/gal are annual, year 1):
 *   egrid (defaults to EGRID2023), subregion, import_kwh_before, import_kwh_after, export_kwh = 0,
 *   genset_fuel_gal = 0           project (after) genset fuel, gal,
 *   genset_fuel_gal_before = 0    baseline (existing-site) genset fuel, gal (wave-4 Ruth F-5; index.js passes it),
 *   diesel_kg_co2_per_gal = 10.2 [S56 H]. Throws EngineError('UNKNOWN_EGRID_SUBREGION') when the subregion is
 * missing from the table (schema.js blocks a missing subregion before this point: EGRID_SUBREGION_REQUIRED).
 */
export function computeEmissions({ egrid = EGRID2023, subregion, import_kwh_before, import_kwh_after, export_kwh = 0, genset_fuel_gal = 0, genset_fuel_gal_before = 0, diesel_kg_co2_per_gal = DEFAULT_DIESEL_KG_CO2_PER_GAL }) {
  assertLabelsClean();
  if (!egrid || !egrid.subregions) throw new EngineError('EGRID_TABLE', 'egrid', 'eGRID table is missing.');
  if (typeof subregion !== 'string' || !subregion) {
    throw new EngineError('EGRID_SUBREGION_REQUIRED', 'site.location.egrid_subregion', 'An eGRID subregion is required.');
  }
  if (!Object.prototype.hasOwnProperty.call(egrid.subregions, subregion)) {
    throw new EngineError('UNKNOWN_EGRID_SUBREGION', 'site.location.egrid_subregion', `Unknown eGRID subregion '${subregion}'.`);
  }
  finiteNonNeg(import_kwh_before, 'import_kwh_before');
  finiteNonNeg(import_kwh_after, 'import_kwh_after');
  finiteNonNeg(export_kwh, 'export_kwh');
  finiteNonNeg(genset_fuel_gal, 'genset_fuel_gal');
  finiteNonNeg(genset_fuel_gal_before, 'genset_fuel_gal_before');
  finiteNonNeg(diesel_kg_co2_per_gal, 'assumptions.emissions.diesel_kg_co2_per_gal');

  const row = egrid.subregions[subregion];
  const tot = row.total_output_co2e_lb_per_mwh;
  finiteNonNeg(tot, `egrid.subregions.${subregion}.total_output_co2e_lb_per_mwh`);
  const nb = row.nonbaseload_co2e_lb_per_mwh;
  const avoidedAvailable = typeof nb === 'number' && Number.isFinite(nb) && nb >= 0;

  const kTot = lbPerMwhToKgPerKwh(tot);
  const before = import_kwh_before * kTot;
  const after = import_kwh_after * kTot;
  const avoided = avoidedAvailable ? (import_kwh_before - import_kwh_after + export_kwh) * lbPerMwhToKgPerKwh(nb) : null;
  const onsiteAfter = galToKgCo2(genset_fuel_gal, diesel_kg_co2_per_gal);
  const onsiteBefore = galToKgCo2(genset_fuel_gal_before, diesel_kg_co2_per_gal);
  const onsiteDelta = onsiteAfter - onsiteBefore;

  return {
    subregion,
    egrid_edition: egrid.edition || 'eGRID2023',
    source: egrid.source || 'S31',
    location_based: { method_label: EMISSIONS_LABELS.location_based, factor_lb_per_mwh: tot, before_kg_co2e: before, after_kg_co2e: after },
    avoided: { method_label: EMISSIONS_LABELS.avoided, available: avoidedAvailable, factor_lb_per_mwh: avoidedAvailable ? nb : null, avoided_kg_co2e: avoided },
    onsite_combustion_kg_co2: onsiteAfter,
    onsite_before_kg_co2: onsiteBefore,
    onsite_after_kg_co2: onsiteAfter,
    onsite_delta_kg_co2: onsiteDelta,
    net_reduction_kg_co2e: avoidedAvailable ? avoided - onsiteDelta : null,
    market_based_note_key: 'scope2_market_based_not_modelled',
  };
}

/** Non-blocking findings for index.js to concatenate (Result.emissions itself carries no warnings array). */
export function emissionsWarnings(em) {
  const out = [];
  if (!em.avoided.available) {
    out.push({ code: 'AVOIDED_EMISSIONS_NOT_AVAILABLE', severity: 'info', module: 'emissions', message: `No eGRID non-baseload factor for ${em.subregion}; avoided emissions are shown as 'not available'.`, result_key: 'emissions.avoided' });
  }
  if (em.net_reduction_kg_co2e !== null && em.net_reduction_kg_co2e < 0) {
    out.push({ code: 'NET_EMISSIONS_INCREASE', severity: 'warn', module: 'emissions', message: 'The increase in on-site combustion versus the existing site exceeds the estimated avoided grid emissions; the design increases emissions on this method.', result_key: 'emissions.net_reduction_kg_co2e' });
  }
  out.push({ code: 'EMISSIONS_AVOIDED_METHOD', severity: 'info', module: 'emissions', message: 'Avoided emissions use the eGRID non-baseload rate as a simple proxy; hourly marginal rates (Cambium) are planned for v2.', result_key: 'emissions.avoided' });
  return out;
}
