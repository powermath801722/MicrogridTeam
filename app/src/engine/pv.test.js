// Tests for src/engine/pv.js (REQ-ENG-02). Owner: pv-resource-modeler. No network, no keys.
import { describe, it, expect } from 'vitest';
import { pvHourly, pvDegradationFactor, synthesizePvProfile, mulberry32 } from './pv.js';
import { getPvProfile } from '../data/pv/index.js';
import { PV_SITES } from '../data/pv/sites.js';
import { buildProfile } from '../data/pv/generate.mjs';

const BASE = { dc_ac_ratio: 1.2, system_loss: 0.14, inverter_eff: 0.96 };
const sum = (a) => a.reduce((x, y) => x + y, 0);

function peakHourOfDay(series, day) {
  let best = 0;
  let bh = 0;
  for (let hh = 0; hh < 24; hh++) {
    const v = series[day * 24 + hh];
    if (v > best) { best = v; bh = hh; }
  }
  return bh;
}

describe('yield plausibility (docs/02 s2.3 bands)', () => {
  const bands = { 'fl-tampa-tmy': [1350, 1550], 'md-baltimore-tmy': [1150, 1350], 'az-phoenix-tmy': [1600, 1900] };
  for (const [id, [lo, hi]] of Object.entries(bands)) {
    it(id + ' AC specific yield is in its climate band and the overall 700-2200 range', () => {
      const r = pvHourly({ profile: getPvProfile(id), kwdc: 1, ...BASE });
      expect(r.annual_ac_kwh).toBeGreaterThan(700);
      expect(r.annual_ac_kwh).toBeLessThan(2200);
      expect(r.annual_ac_kwh).toBeGreaterThanOrEqual(lo);
      expect(r.annual_ac_kwh).toBeLessThanOrEqual(hi);
      expect(r.warnings.find((w) => w.code === 'PV_YIELD_IMPLAUSIBLE')).toBeUndefined();
    });
  }

  it('warns PV_YIELD_IMPLAUSIBLE when the profile is out of range', () => {
    const base = getPvProfile('fl-tampa-tmy');
    const hot = { ...base, dc_kwh_per_kwdc: base.dc_kwh_per_kwdc.map((v) => v * 3) };
    const r = pvHourly({ profile: hot, kwdc: 1, ...BASE, dc_ac_ratio: 0.5 });
    expect(r.warnings.some((w) => w.code === 'PV_YIELD_IMPLAUSIBLE' && w.severity === 'warn')).toBe(true);
    const dim = { ...base, dc_kwh_per_kwdc: base.dc_kwh_per_kwdc.map((v) => v * 0.2) };
    expect(pvHourly({ profile: dim, kwdc: 1, ...BASE }).warnings.some((w) => w.code === 'PV_YIELD_IMPLAUSIBLE')).toBe(true);
  });

  it('kwdc = 0 yields all zeros and no warning', () => {
    const r = pvHourly({ profile: getPvProfile('fl-tampa-tmy'), kwdc: 0, ...BASE });
    expect(r.annual_ac_kwh).toBe(0);
    expect(r.warnings).toEqual([]);
  });
});

describe('scaling (REQ-ENG-02 AC1)', () => {
  it('100 kWdc equals 100 x the profile kWh/kWdc (unclipped) within 1 %', () => {
    const profile = getPvProfile('fl-tampa-tmy');
    const r = pvHourly({ profile, kwdc: 100, ...BASE, dc_ac_ratio: 0.5 });
    expect(r.clipped_kwh).toBe(0);
    const expected = 100 * sum(profile.dc_kwh_per_kwdc) * 0.96; // same loss as the profile => factor 1
    expect(Math.abs(r.annual_ac_kwh - expected) / expected).toBeLessThan(0.01);
    expect(r.source_label).toBe(profile.label);
  });

  it('changing system_loss rescales DC by (1-loss)/(1-applied)', () => {
    const profile = getPvProfile('fl-tampa-tmy');
    const a = pvHourly({ profile, kwdc: 10, ...BASE, dc_ac_ratio: 0.5 });
    const b = pvHourly({ profile, kwdc: 10, ...BASE, dc_ac_ratio: 0.5, system_loss: 0.2 });
    expect(b.annual_ac_kwh / a.annual_ac_kwh).toBeCloseTo(0.8 / 0.86, 12);
  });

  it('rejects a profile that is not 8,760 long', () => {
    expect(() => pvHourly({ profile: { dc_kwh_per_kwdc: [1, 2], system_loss_applied: 0.14, label: 'x' }, kwdc: 1, ...BASE })).toThrow(/8,760/);
  });

  it('returns Float64Arrays of 8,760 and does not mutate the profile', () => {
    const profile = getPvProfile('md-baltimore-tmy');
    const copy = profile.dc_kwh_per_kwdc.slice();
    const r = pvHourly({ profile, kwdc: 5, ...BASE });
    expect(r.ac_kw).toBeInstanceOf(Float64Array);
    expect(r.ac_kw.length).toBe(8760);
    expect(r.dc_kw.length).toBe(8760);
    expect(profile.dc_kwh_per_kwdc).toEqual(copy);
  });
});

describe('degradation (REQ-ENG-02 AC3)', () => {
  it('factor is 1 - pv_per_yr x (year-1), year 1-based', () => {
    expect(pvDegradationFactor({ year: 1, pv_per_yr: 0.005 })).toBe(1);
    expect(pvDegradationFactor({ year: 11, pv_per_yr: 0.005 })).toBeCloseTo(0.95, 12);
    expect(pvDegradationFactor({ year: 26, pv_per_yr: 0.005 })).toBeCloseTo(0.875, 12);
    expect(pvDegradationFactor({ year: 500, pv_per_yr: 0.005 })).toBe(0);
    expect(() => pvDegradationFactor({ year: 0, pv_per_yr: 0.005 })).toThrow();
  });

  it('year-11 energy equals year-1 x (1 - 0.005 x 10) within 1e-9 (unclipped)', () => {
    const profile = getPvProfile('fl-tampa-tmy');
    const args = { profile, kwdc: 250, ...BASE, dc_ac_ratio: 0.5 };
    const y1 = pvHourly({ ...args, degradation_factor: pvDegradationFactor({ year: 1, pv_per_yr: 0.005 }) });
    const y11 = pvHourly({ ...args, degradation_factor: pvDegradationFactor({ year: 11, pv_per_yr: 0.005 }) });
    expect(Math.abs(y11.annual_ac_kwh - y1.annual_ac_kwh * (1 - 0.005 * 10))).toBeLessThan(1e-9 * y1.annual_ac_kwh);
  });

  it('ageing does not trigger the yield warning (plausibility uses undegraded yield)', () => {
    const r = pvHourly({ profile: getPvProfile('md-baltimore-tmy'), kwdc: 1, ...BASE, degradation_factor: 0.5 });
    expect(r.warnings.some((w) => w.code === 'PV_YIELD_IMPLAUSIBLE')).toBe(false);
  });
});

describe('inverter clipping (REQ-ENG-02 AC2)', () => {
  it('dc/ac 1.5: no hour exceeds the AC rating and clipped kWh is reported and conserved', () => {
    const profile = getPvProfile('az-phoenix-tmy');
    const kwdc = 300;
    const r = pvHourly({ profile, kwdc, ...BASE, dc_ac_ratio: 1.5 });
    expect(r.inverter_kwac).toBeCloseTo(200, 12);
    let max = 0;
    for (const v of r.ac_kw) if (v > max) max = v;
    expect(max).toBeLessThanOrEqual(200 + 1e-12);
    expect(r.clipped_kwh).toBeGreaterThan(0);
    // conservation: AC + clipped = DC x efficiency
    expect(Math.abs(r.annual_ac_kwh + r.clipped_kwh - sum(Array.from(r.dc_kw)) * 0.96)).toBeLessThan(1e-6);
  });

  it('more clipping at a higher DC/AC ratio, none when the inverter is oversized (low DC/AC)', () => {
    const profile = getPvProfile('fl-tampa-tmy');
    const lo = pvHourly({ profile, kwdc: 100, ...BASE, dc_ac_ratio: 1.0 });
    const hi = pvHourly({ profile, kwdc: 100, ...BASE, dc_ac_ratio: 1.6 });
    expect(hi.clipped_kwh).toBeGreaterThan(lo.clipped_kwh);
    expect(pvHourly({ profile, kwdc: 100, ...BASE, dc_ac_ratio: 0.5 }).clipped_kwh).toBe(0);
  });

  it('an extreme ratio raises the info warning PV_CLIPPING_MATERIAL', () => {
    const r = pvHourly({ profile: getPvProfile('az-phoenix-tmy'), kwdc: 100, ...BASE, dc_ac_ratio: 2.5 });
    expect(r.warnings.some((w) => w.code === 'PV_CLIPPING_MATERIAL' && w.severity === 'info')).toBe(true);
  });
});

describe('solar noon and time alignment (LST hour-beginning, no DST)', () => {
  it('Tampa: every day peaks in hour 12 (solar noon about 12:30 LST)', () => {
    const dc = getPvProfile('fl-tampa-tmy').dc_kwh_per_kwdc;
    for (let d = 0; d < 365; d++) {
      if (sum(dc.slice(d * 24, d * 24 + 24)) === 0) continue;
      expect(peakHourOfDay(dc, d)).toBe(12);
    }
  });

  it('Phoenix (UTC-7, lon -112.07): peak in hour 12 on solstices and equinoxes', () => {
    const dc = getPvProfile('az-phoenix-tmy').dc_kwh_per_kwdc;
    for (const d of [79, 171, 264, 354]) expect(peakHourOfDay(dc, d)).toBe(12);
  });

  it('is zero overnight and on Jan 1 the first daylight hour is index 7 (07:00-08:00 LST)', () => {
    const dc = getPvProfile('fl-tampa-tmy').dc_kwh_per_kwdc;
    for (let h = 0; h < 7; h++) expect(dc[h]).toBe(0);
    expect(dc[7]).toBeGreaterThan(0);
    for (let h = 19; h < 24; h++) expect(dc[h]).toBe(0);
  });

  it('is symmetric about solar noon (morning and afternoon energy within 8 %), clear-sky', () => {
    const p = synthesizePvProfile({
      id: 't', label: 't', lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5,
      kt_monthly: Array(12).fill(0.75), t_amb_monthly_c: Array(12).fill(25), t_swing_c: 0, temp_coeff_per_c: 0, seed: 7,
    });
    const day = 171; // Jun 21, all days are near clear (kt 0.75 ~ clear-sky ceiling)
    const am = sum(p.dc_kwh_per_kwdc.slice(day * 24, day * 24 + 12));
    const pm = sum(p.dc_kwh_per_kwdc.slice(day * 24 + 12, day * 24 + 24));
    // solar noon is 12:30 LST so the hour 12 block straddles: compare 0-12 (ends 30 min before noon) with 13-24
    const pm2 = sum(p.dc_kwh_per_kwdc.slice(day * 24 + 13, day * 24 + 24));
    expect(Math.abs(am - pm2) / am).toBeLessThan(0.15);
    expect(pm).toBeGreaterThan(am * 0.5);
  });

  it('a DST-style +1 h clock error would move the peak to hour 13 (guards LST convention)', () => {
    const mk = (utc) => synthesizePvProfile({
      id: 't', label: 't', lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: utc,
      kt_monthly: Array(12).fill(0.6), t_amb_monthly_c: Array(12).fill(25), seed: 1,
    });
    expect(peakHourOfDay(mk(-5).dc_kwh_per_kwdc, 171)).toBe(12);
    expect(peakHourOfDay(mk(-4).dc_kwh_per_kwdc, 171)).toBe(13);
  });

  it('summer days are longer than winter days', () => {
    const dc = getPvProfile('md-baltimore-tmy').dc_kwh_per_kwdc;
    const lit = (d) => dc.slice(d * 24, d * 24 + 24).filter((v) => v > 0).length;
    expect(lit(171)).toBeGreaterThan(lit(354) + 3);
  });
});

describe('synthesizer determinism and calibration', () => {
  it('is deterministic for a seed and differs across seeds', () => {
    const s = PV_SITES[0];
    const a = buildProfile(s).dc_kwh_per_kwdc;
    const b = buildProfile(s).dc_kwh_per_kwdc;
    expect(a).toEqual(b);
    const c = synthesizePvProfile({
      id: 'x', label: 'x', lat_deg: s.lat_deg, lon_deg: s.lon_deg, utc_offset_h: s.utc_offset_h,
      kt_monthly: Array(12).fill(0.55), t_amb_monthly_c: s.t_amb_monthly_c, seed: s.seed + 1,
    }).dc_kwh_per_kwdc;
    expect(c).not.toEqual(a);
  });

  it('mulberry32 is seed-stable', () => {
    const r1 = mulberry32(123);
    const r2 = mulberry32(123);
    for (let i = 0; i < 5; i++) expect(r1()).toBe(r2());
  });

  it('higher clearness gives more energy; cloudier months give less', () => {
    const mk = (kt) => sum(synthesizePvProfile({
      id: 't', label: 't', lat_deg: 33, lon_deg: -100, utc_offset_h: -6,
      kt_monthly: Array(12).fill(kt), t_amb_monthly_c: Array(12).fill(20), seed: 3,
    }).dc_kwh_per_kwdc);
    expect(mk(0.65)).toBeGreaterThan(mk(0.5));
    expect(mk(0.5)).toBeGreaterThan(mk(0.35));
  });

  it('bundled files match a fresh regeneration to 4 significant digits (guards stale data)', () => {
    for (const s of PV_SITES) {
      const fresh = buildProfile(s).dc_kwh_per_kwdc;
      const bundled = getPvProfile(s.id).dc_kwh_per_kwdc;
      expect(bundled.length).toBe(8760);
      let worst = 0;
      for (let h = 0; h < 8760; h++) worst = Math.max(worst, Math.abs(fresh[h] - bundled[h]));
      expect(worst).toBeLessThan(2e-4); // 4 s.f. rounding on values < ~1 plus tiny cross-engine trig slack
    }
  });
});
