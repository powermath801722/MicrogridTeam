// PV hourly model (REQ-ENG-02). Owner: pv-resource-modeler (Kai). ADR 0002 §3.1.
//
// Two things live here:
//   1. pvHourly / pvDegradationFactor: pure scaling of a per-kWdc PvProfile (bundled or live PVWatts)
//      into AC/DC kW series with inverter clipping and degradation.
//   2. synthesizePvProfile: the OFFLINE FALLBACK generator (clear-sky x monthly clearness index x
//      tilted-plane transposition x temperature derate). It is used to GENERATE the bundled profiles
//      in src/data/pv/ (run `node src/data/pv/generate.mjs`) and is also callable at run time.
//
// DATA TIER: the synthesizer output is a SYNTHETIC FALLBACK, not PVWatts / NSRDB output. It follows the
// PVWatts method (plane-of-array irradiance, cell-temperature derate, 14 % system loss [S13 H]) but its
// weather is an idealised clear-sky curve scaled to a monthly clearness index plus seeded day-to-day
// cloudiness. Accuracy limits are listed in the header of src/data/pv/index.js.
//
// Time base (ADR 0002 §0.1): index h = 0 is Jan 1 00:00-01:00 LOCAL STANDARD TIME, hour-beginning, no DST.
// Determinism (§0.4): no Date, no Math.random, no fetch. The only randomness is mulberry32 with an explicit
// seed. Trig/exp are used ONLY inside synthesizePvProfile (generation); pvHourly uses + - * / min/max only.
// The bundled data files are committed literals, so run-time results do not depend on the JS engine's trig.

import { EngineError } from './errors.js';

export const HOURS_PER_YEAR = 8760;
/** Plausibility band for annual specific yield, kWh/kWdc/yr (docs/02 §2.3). */
export const YIELD_PLAUSIBLE_MIN = 700;
export const YIELD_PLAUSIBLE_MAX = 2200;

const MODULE = 'pv';

function warning(code, severity, message, result_key) {
  const w = { code, severity, module: MODULE, message };
  if (result_key) w.result_key = result_key;
  return w;
}

function isArr8760(a) {
  return (Array.isArray(a) || ArrayBuffer.isView(a)) && a.length === HOURS_PER_YEAR;
}

/**
 * Year-y PV derating factor: 1 - pv_per_yr * (year - 1). Year is 1-based (REQ-ENG-02 AC3). Floored at 0.
 * @param {{year:number, pv_per_yr:number}} p
 */
export function pvDegradationFactor({ year, pv_per_yr }) {
  if (!Number.isFinite(year) || year < 1) throw new EngineError('RANGE', 'pv.year', 'PV project year must be >= 1 (1-based).');
  if (!Number.isFinite(pv_per_yr) || pv_per_yr < 0) throw new EngineError('RANGE', 'pv.pv_per_yr', 'PV degradation must be a non-negative fraction per year.');
  const f = 1 - pv_per_yr * (year - 1);
  return f < 0 ? 0 : f;
}

/**
 * Scale a per-kWdc profile into hourly kW series.
 *   dc_kw[h] = profile.dc_kwh_per_kwdc[h] * kwdc * (1 - system_loss)/(1 - profile.system_loss_applied) * degradation_factor
 *   inverter_kwac = kwdc / dc_ac_ratio
 *   ac_kw[h] = min(dc_kw[h] * inverter_eff, inverter_kwac)
 * @returns {{ac_kw:Float64Array, dc_kw:Float64Array, inverter_kwac:number, clipped_kwh:number, annual_ac_kwh:number, source_label:string, warnings:object[]}}
 */
export function pvHourly({ profile, kwdc, dc_ac_ratio, system_loss, inverter_eff, degradation_factor = 1 }) {
  if (!profile || !isArr8760(profile.dc_kwh_per_kwdc)) {
    throw new EngineError('LENGTH', 'pv.profile.dc_kwh_per_kwdc', 'PV profile must hold exactly 8,760 hourly values.');
  }
  if (!Number.isFinite(kwdc) || kwdc < 0) throw new EngineError('RANGE', 'design.pv.kwdc', 'PV size (kWdc) must be a non-negative number.');
  if (!Number.isFinite(dc_ac_ratio) || dc_ac_ratio <= 0) throw new EngineError('RANGE', 'design.pv.dc_ac_ratio', 'DC/AC ratio must be > 0.');
  if (!Number.isFinite(system_loss) || system_loss < 0 || system_loss >= 1) throw new EngineError('RANGE', 'design.pv.system_loss', 'System loss must be a fraction in [0, 1).');
  if (!Number.isFinite(inverter_eff) || inverter_eff <= 0 || inverter_eff > 1) throw new EngineError('RANGE', 'design.pv.inverter_eff', 'Inverter efficiency must be a fraction in (0, 1].');
  if (!Number.isFinite(degradation_factor) || degradation_factor < 0) throw new EngineError('RANGE', 'pv.degradation_factor', 'Degradation factor must be >= 0.');
  const applied = profile.system_loss_applied;
  if (!Number.isFinite(applied) || applied < 0 || applied >= 1) {
    throw new EngineError('RANGE', 'pv.profile.system_loss_applied', 'Profile system_loss_applied must be a fraction in [0, 1).');
  }

  const dc_kw = new Float64Array(HOURS_PER_YEAR);
  const ac_kw = new Float64Array(HOURS_PER_YEAR);
  const scale = (kwdc * (1 - system_loss) / (1 - applied)) * degradation_factor;
  const inverter_kwac = kwdc / dc_ac_ratio;
  const src = profile.dc_kwh_per_kwdc;
  let annual = 0;
  let clipped = 0;
  for (let h = 0; h < HOURS_PER_YEAR; h++) {
    const dc = src[h] * scale;
    dc_kw[h] = dc;
    const uncl = dc * inverter_eff;
    if (uncl > inverter_kwac) {
      ac_kw[h] = inverter_kwac;
      clipped += uncl - inverter_kwac;
    } else {
      ac_kw[h] = uncl;
    }
    annual += ac_kw[h];
  }

  const warnings = [];
  if (kwdc > 0) {
    // Plausibility is judged on the undegraded specific yield so ageing does not trigger it.
    const specific = degradation_factor > 0 ? annual / kwdc / degradation_factor : 0;
    if (specific < YIELD_PLAUSIBLE_MIN || specific > YIELD_PLAUSIBLE_MAX) {
      warnings.push(warning(
        'PV_YIELD_IMPLAUSIBLE', 'warn',
        'Annual PV yield of ' + String(Math.floor(specific)) + ' kWh/kWdc/yr is outside the plausible ' + String(YIELD_PLAUSIBLE_MIN) +
          '-' + String(YIELD_PLAUSIBLE_MAX) + ' kWh/kWdc/yr range (docs/02 s2.3). Check the PV profile and derates.',
        'annual.pv_kwh'));
    }
    if (clipped > 0 && annual + clipped > 0 && clipped / (annual + clipped) > 0.05) {
      warnings.push(warning(
        'PV_CLIPPING_MATERIAL', 'info',
        'Inverter clipping removes more than 5 % of PV energy at this DC/AC ratio.', 'annual.pv_clipped_kwh'));
    }
  }

  return { ac_kw, dc_kw, inverter_kwac, clipped_kwh: clipped, annual_ac_kwh: annual, source_label: String(profile.label), warnings };
}

// ---------------------------------------------------------------------------------------------
// Offline fallback synthesizer (generation-time; trig allowed here)
// ---------------------------------------------------------------------------------------------

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const D2R = Math.PI / 180;

/** mulberry32 PRNG. Seeded explicitly by callers (ADR 0002 §0.4). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Erbs et al. (1982) diffuse fraction vs hourly clearness index. */
function erbsDiffuseFraction(kt) {
  if (kt <= 0.22) return 1 - 0.09 * kt;
  if (kt <= 0.8) return 0.9511 - 0.1604 * kt + 4.388 * kt * kt - 16.638 * kt * kt * kt + 12.336 * kt * kt * kt * kt;
  return 0.165;
}

/**
 * Synthesize a per-kWdc hourly DC profile (LST hour-beginning, 8,760 values).
 *
 * Method: Spencer declination/equation of time; Haurwitz clear-sky GHI; per-month scale so the monthly mean
 * clearness index equals kt_monthly; seeded daily cloudiness (mean-preserving, clipped at clear-sky);
 * Erbs diffuse split; Hay-Davies transposition to the tilted plane; cell-temperature derate; system loss.
 * Four sub-steps per hour are averaged so sunrise/sunset hours and solar-noon alignment are resolved.
 *
 * @param {object} p
 * @param {string} p.id
 * @param {string} p.label
 * @param {number} p.lat_deg @param {number} p.lon_deg @param {number} p.utc_offset_h  LST offset, e.g. -5
 * @param {number[]} p.kt_monthly       12 monthly mean clearness indices (GHI / extraterrestrial horizontal), 0.2-0.8
 * @param {number[]} p.t_amb_monthly_c  12 monthly mean ambient temperatures, deg C
 * @param {number} [p.tilt_deg=20] @param {number} [p.azimuth_deg=180]  compass azimuth, 180 = south
 * @param {number} [p.system_loss=0.14] @param {number} [p.albedo=0.2] @param {number} [p.t_swing_c=5]
 * @param {number} [p.temp_coeff_per_c=-0.0047]  PVWatts standard module [S13]
 * @param {number} [p.cell_rise_c_per_wm2=0.03]  cell minus ambient temperature per W/m2 POA (roof-ish)
 * @param {number} [p.seed=1]
 * @returns PvProfile (ADR 0002 §3.1) plus origin/data_tier fields. Values are NOT rounded (callers round for storage).
 */
export function synthesizePvProfile(p) {
  const {
    id, label, lat_deg, lon_deg, utc_offset_h, kt_monthly, t_amb_monthly_c,
    tilt_deg = 20, azimuth_deg = 180, system_loss = 0.14, albedo = 0.2, t_swing_c = 5,
    temp_coeff_per_c = -0.0047, cell_rise_c_per_wm2 = 0.03, seed = 1,
  } = p;
  if (!Array.isArray(kt_monthly) || kt_monthly.length !== 12 || !Array.isArray(t_amb_monthly_c) || t_amb_monthly_c.length !== 12) {
    throw new EngineError('LENGTH', 'pv.synth', 'kt_monthly and t_amb_monthly_c must each hold 12 monthly values.');
  }
  const SUB = 4;
  const phi = lat_deg * D2R;
  const beta = tilt_deg * D2R;
  const gamma = (azimuth_deg - 180) * D2R; // measured from south, east negative
  const sinPhi = Math.sin(phi), cosPhi = Math.cos(phi), sinB = Math.sin(beta), cosB = Math.cos(beta);
  const cosG = Math.cos(gamma), sinG = Math.sin(gamma);
  const lonCorrH = (lon_deg - 15 * utc_offset_h) / 15; // hours: solar time = LST + this + EoT/60

  // Pass 1: per-step geometry, clear-sky GHI, and per-day / per-month clear-sky energy.
  const n = HOURS_PER_YEAR * SUB;
  const cosz = new Float64Array(n);
  const ghiClear = new Float64Array(n);
  const i0 = new Float64Array(n); // extraterrestrial normal irradiance, W/m2
  const cosTheta = new Float64Array(n);
  const monthOfDay = new Uint8Array(365);
  {
    let d = 0;
    for (let m = 0; m < 12; m++) for (let k = 0; k < DAYS_IN_MONTH[m]; k++) monthOfDay[d++] = m;
  }
  const eClearDay = new Float64Array(365);
  const h0Month = new Float64Array(12);
  const eClearMonth = new Float64Array(12);

  for (let d = 0; d < 365; d++) {
    const B = (2 * Math.PI * d) / 365;
    const decl = 0.006918 - 0.399912 * Math.cos(B) + 0.070257 * Math.sin(B) - 0.006758 * Math.cos(2 * B) + 0.000907 * Math.sin(2 * B) - 0.002697 * Math.cos(3 * B) + 0.00148 * Math.sin(3 * B);
    const eotMin = 229.18 * (0.000075 + 0.001868 * Math.cos(B) - 0.032077 * Math.sin(B) - 0.014615 * Math.cos(2 * B) - 0.04089 * Math.sin(2 * B));
    const e0 = 1.00011 + 0.034221 * Math.cos(B) + 0.00128 * Math.sin(B) + 0.000719 * Math.cos(2 * B) + 0.000077 * Math.sin(2 * B);
    const ion = 1367 * e0;
    const sinD = Math.sin(decl), cosD = Math.cos(decl);
    for (let hh = 0; hh < 24; hh++) {
      for (let s = 0; s < SUB; s++) {
        const idx = (d * 24 + hh) * SUB + s;
        const tLst = hh + (s + 0.5) / SUB;
        const solarTime = tLst + lonCorrH + eotMin / 60;
        const w = 15 * (solarTime - 12) * D2R;
        const cw = Math.cos(w), sw = Math.sin(w);
        const cz = sinPhi * sinD + cosPhi * cosD * cw;
        if (cz <= 0.017) { cosz[idx] = 0; continue; }
        cosz[idx] = cz;
        i0[idx] = ion;
        const ghi = 1098 * cz * Math.exp(-0.059 / cz); // Haurwitz clear-sky GHI
        ghiClear[idx] = ghi;
        const ct = sinD * sinPhi * cosB - sinD * cosPhi * sinB * cosG + cosD * cosPhi * cosB * cw + cosD * sinPhi * sinB * cosG * cw + cosD * sinB * sinG * sw;
        cosTheta[idx] = ct > 0 ? ct : 0;
        const m = monthOfDay[d];
        eClearDay[d] += ghi / SUB;
        eClearMonth[m] += ghi / SUB;
        h0Month[m] += (ion * cz) / SUB;
      }
    }
  }

  // Per-month clear-sky-index scale and seeded daily cloudiness, mean-preserving (energy weighted).
  const rnd = mulberry32(seed);
  const kDay = new Float64Array(365);
  {
    const w = new Float64Array(365);
    for (let d = 0; d < 365; d++) { const u = rnd(); w[d] = 0.3 + 0.7 * Math.sqrt(u); }
    let d0 = 0;
    for (let m = 0; m < 12; m++) {
      const nd = DAYS_IN_MONTH[m];
      let sTarget = eClearMonth[m] > 0 ? (kt_monthly[m] * h0Month[m]) / eClearMonth[m] : 0;
      if (sTarget > 1) sTarget = 1;
      // bisection on c so energy-weighted mean of min(1, c*w) equals sTarget
      let lo = 0, hi = 1 / 0.3 + 1;
      for (let it = 0; it < 60; it++) {
        const mid = 0.5 * (lo + hi);
        let num = 0, den = 0;
        for (let k = 0; k < nd; k++) { const e = eClearDay[d0 + k]; const v = mid * w[d0 + k]; num += e * (v > 1 ? 1 : v); den += e; }
        if (den > 0 && num / den < sTarget) lo = mid; else hi = mid;
      }
      const c = 0.5 * (lo + hi);
      for (let k = 0; k < nd; k++) { const v = c * w[d0 + k]; kDay[d0 + k] = v > 1 ? 1 : v; }
      d0 += nd;
    }
  }

  // Pass 2: irradiance split, transposition, temperature, loss.
  const dc = new Array(HOURS_PER_YEAR);
  const cosBetaHalf = (1 + cosB) / 2;
  const groundF = (albedo * (1 - cosB)) / 2;
  for (let d = 0; d < 365; d++) {
    const m = monthOfDay[d];
    for (let hh = 0; hh < 24; hh++) {
      let acc = 0;
      for (let s = 0; s < SUB; s++) {
        const idx = (d * 24 + hh) * SUB + s;
        const cz = cosz[idx];
        if (cz <= 0) continue;
        const ghi = ghiClear[idx] * kDay[d];
        const ktH = ghi / (i0[idx] * cz);
        const dhi = ghi * erbsDiffuseFraction(ktH > 0 ? ktH : 0);
        let dni = (ghi - dhi) / cz;
        const dniMax = 0.85 * i0[idx];
        if (dni > dniMax) dni = dniMax;
        if (dni < 0) dni = 0;
        const ai = dni / i0[idx];
        const rb = cosTheta[idx] / cz;
        const poa = dni * cosTheta[idx] + dhi * (ai * rb + (1 - ai) * cosBetaHalf) + ghi * groundF;
        const tLst = hh + (s + 0.5) / SUB;
        const tAmb = t_amb_monthly_c[m] + t_swing_c * Math.cos(((tLst - 15) * 2 * Math.PI) / 24);
        const tCell = tAmb + cell_rise_c_per_wm2 * poa;
        acc += (poa / 1000) * (1 + temp_coeff_per_c * (tCell - 25));
      }
      dc[d * 24 + hh] = (acc / SUB) * (1 - system_loss);
    }
  }

  return {
    id, label,
    source: 'S13',
    data_tier: 'synthetic-fallback',
    origin: 'Synthetic clear-sky x monthly-clearness fallback (Haurwitz + Erbs + Hay-Davies, PVWatts-style cell-temperature derate). NOT PVWatts or NSRDB output.',
    lat_deg, lon_deg, utc_offset_h, time_basis: 'LST hour-beginning',
    tilt_deg, azimuth_deg, system_loss_applied: system_loss, inverter_eff: 0.96,
    dc_kwh_per_kwdc: dc,
    ac_kwh_per_kwdc: null,
  };
}
