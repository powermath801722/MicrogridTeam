// Bundled PV profiles for the three sample sites (ADR 0002 §5.3). Owner: pv-resource-modeler.
//
// DATA TIER: every bundled profile here is a SYNTHETIC FALLBACK produced by synthesizePvProfile()
// (src/engine/pv.js): Haurwitz clear-sky GHI scaled to a monthly clearness index with seeded daily
// cloudiness, Erbs diffuse split, Hay-Davies tilted-plane transposition, PVWatts-style temperature derate
// and 14 % system loss [S13 H]. They are NOT PVWatts V8 / NSRDB TMY output.
//
// Accuracy limits (use for screening only; the proposal must carry the label):
//  - Monthly energy is calibrated to approximate recalled climatology (status V), so annual specific yield is
//    good to roughly +/-10-15 % against a true NSRDB TMY run, and individual months can be off by 15-20 %.
//  - Day-to-day weather is pseudo-random (seeded), not observed: hourly/daily correlation with real weather,
//    storm-day sequences and multi-day cloudy spells are NOT represented. Outage-survival results that depend
//    on bad-weather days (docs/02 s2.5) are therefore optimistic or arbitrary on this series.
//  - No horizon/shading, snow, soiling seasonality, IAM, spectral or bifacial effects beyond the flat 14 % loss.
//  - Cell temperature uses a single roof-mount-like rise coefficient and a sinusoidal diurnal ambient swing.
//  - Time base: LST hour-beginning, 365 days (no Feb 29), no DST.
// Use the opt-in live path (/api/pvwatts, REQ-ENG-03) for real TMY data.
//
// The "-tmy" suffix of the ids is a naming convention fixed by ADR 0002 (id 'fl-tampa-tmy'); labels and
// data_tier state the true tier.

import { EngineError } from '../../engine/errors.js';
import tampa from './profile-fl-tampa-tmy.js';
import baltimore from './profile-md-baltimore-tmy.js';
import phoenix from './profile-az-phoenix-tmy.js';

const PROFILES = Object.freeze([tampa, baltimore, phoenix]);

/** Catalogue for UIs: one entry per sample-site location. */
export const PV_PROFILES = Object.freeze(
  PROFILES.map((p) => Object.freeze({ id: p.id, label: p.label, lat_deg: p.lat_deg, lon_deg: p.lon_deg })),
);

/** Sample-site id to bundled profile id (fixed pairing, see sites.js). */
export const SAMPLE_SITE_PV_PROFILE = Object.freeze({
  'bayview-clinic': 'fl-tampa-tmy',
  'harbor-school': 'md-baltimore-tmy',
  'riverside-water': 'az-phoenix-tmy',
});

/** @returns the frozen PvProfile for `id`; throws EngineError('UNKNOWN_PV_PROFILE'). */
export function getPvProfile(id) {
  for (const p of PROFILES) if (p.id === id) return p;
  throw new EngineError('UNKNOWN_PV_PROFILE', 'site.pv.profile_id', 'Unknown PV profile id: ' + String(id).slice(0, 64));
}

function isValidInlineProfile(p) {
  return !!p && typeof p === 'object' && Array.isArray(p.dc_kwh_per_kwdc) && p.dc_kwh_per_kwdc.length === 8760 &&
    Number.isFinite(p.system_loss_applied);
}

/**
 * Choose the profile for a study.
 * - inline `profile` (live PVWatts result) wins when it is well formed;
 * - otherwise the bundled `profile_id`;
 * - `live_requested` with no usable inline profile adds warning PV_LIVE_FALLBACK (REQ-ENG-03 AC3).
 * @param {{profile_id:string, profile?:object|null, live_requested?:boolean}} sitePv  the `site.pv` object
 * @returns {{profile:object, warnings:object[]}}
 */
export function resolvePvProfile(sitePv) {
  const warnings = [];
  const inline = sitePv.profile ?? null;
  if (inline !== null && isValidInlineProfile(inline)) return { profile: inline, warnings };
  if (sitePv.live_requested || inline !== null) {
    warnings.push({
      code: 'PV_LIVE_FALLBACK', severity: 'warn', module: 'pv',
      message: 'Live PVWatts data was requested but is not available; using the bundled synthetic fallback PV profile instead.',
      result_key: 'labels.pv_source_label',
    });
  }
  return { profile: getPvProfile(sitePv.profile_id), warnings };
}
