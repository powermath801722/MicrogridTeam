// Unit tests for battery.js (REQ-ENG-05, REQ-ENG-06). Seeded PRNG: mulberry32, seeds written in test names.
import { describe, it, expect } from 'vitest';
import {
  makeBatteryParams, batteryStep, degradeBattery, replacementYears, equivalentFullCycles, SOC_MIN_SEMANTICS,
} from './battery.js';

function mulberry32(a) {
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const base = {
  kwh_usable: 1000, kwh_nameplate: 1100, kw: 250, rte_ac: 0.88, soc_min: 0.10, soc_max: 1.0,
  resilience_soc_floor: null, aux_fraction: 0.005, soh: 1,
};

describe('makeBatteryParams', () => {
  it('separates nameplate and usable; SOC bounds are fractions of usable x SOH', () => {
    const p = makeBatteryParams({ ...base, soh: 0.9 });
    expect(p.capacity_kwh).toBeCloseTo(900, 12);
    expect(p.e_min_kwh).toBeCloseTo(90, 12);
    expect(p.e_max_kwh).toBeCloseTo(900, 12);
    expect(p.e_floor_kwh).toBeCloseTo(90, 12);
    expect(p.aux_kw).toBeCloseTo(5.5, 12); // 0.005 x nameplate 1100, not usable
    expect(p.eta_c).toBe(Math.sqrt(0.88));
    expect(p.eta_d).toBe(p.eta_c);
    expect(p.present).toBe(true);
    expect(SOC_MIN_SEMANTICS).toBe('operator_reserve_on_top_of_vendor_usable');
  });
  it('resilience floor raises e_floor but never below e_min', () => {
    expect(makeBatteryParams({ ...base, resilience_soc_floor: 0.5 }).e_floor_kwh).toBeCloseTo(500, 12);
    expect(makeBatteryParams({ ...base, resilience_soc_floor: 0.05 }).e_floor_kwh).toBeCloseTo(100, 12);
  });
  it('kw = 0 means no battery: not present, no aux', () => {
    const p = makeBatteryParams({ ...base, kw: 0, kwh_usable: 0, kwh_nameplate: 0 });
    expect(p.present).toBe(false);
    expect(p.aux_kw).toBe(0);
    expect(batteryStep(p, 0, 100)).toEqual({ e_kwh_next: 0, charge_kw: 0, discharge_kw: 0, loss_kwh: 0 });
  });
  it('rejects usable > nameplate (REQ-NEG-07) and bad efficiency', () => {
    expect(() => makeBatteryParams({ ...base, kwh_usable: 1200 })).toThrow();
    expect(() => makeBatteryParams({ ...base, rte_ac: 1.2 })).toThrow();
    expect(() => makeBatteryParams({ ...base, soc_min: 0.9, soc_max: 0.5 })).toThrow();
  });
});

describe('batteryStep', () => {
  it('RTE identity: charge 100 kWh AC then discharge everything gives 100 x rte (applied once)', () => {
    const p = makeBatteryParams({ ...base, kwh_usable: 5000, kwh_nameplate: 5000, kw: 1000, soc_min: 0 });
    const c = batteryStep(p, 0, -100);
    expect(c.charge_kw).toBe(100);
    const d = batteryStep(p, c.e_kwh_next, 1000);
    expect(Math.abs(d.discharge_kw - 100 * 0.88)).toBeLessThan(1e-9);
    expect(d.e_kwh_next).toBeCloseTo(0, 9);
  });
  it('power limit and SOC limits clip requests', () => {
    const p = makeBatteryParams(base);
    expect(batteryStep(p, p.e_max_kwh, 9999).discharge_kw).toBe(250); // power-limited
    const full = batteryStep(p, p.e_max_kwh, -100); // no room
    expect(full.charge_kw).toBe(0);
    expect(full.e_kwh_next).toBe(p.e_max_kwh);
    const nearEmpty = batteryStep(p, p.e_min_kwh + 10, 250); // energy-limited: 10 x eta_d
    expect(nearEmpty.discharge_kw).toBeCloseTo(10 * p.eta_d, 12);
    expect(nearEmpty.e_kwh_next).toBeCloseTo(p.e_min_kwh, 9);
  });
  it('resilience floor blocks discharge unless allow_below_floor (outage hours)', () => {
    const p = makeBatteryParams({ ...base, resilience_soc_floor: 0.5 });
    const e = p.e_floor_kwh;
    expect(batteryStep(p, e, 100).discharge_kw).toBe(0);
    const out = batteryStep(p, e, 100, { allow_below_floor: true });
    expect(out.discharge_kw).toBe(100);
    expect(out.e_kwh_next).toBeGreaterThanOrEqual(p.e_min_kwh);
  });
  it('property (seed 20260101): energy balance, SOC bounds, no simultaneous charge/discharge', () => {
    const rnd = mulberry32(20260101);
    const p = makeBatteryParams({ ...base, resilience_soc_floor: 0.3 });
    let e = p.e_max_kwh;
    for (let i = 0; i < 20000; i += 1) {
      const req = (rnd() - 0.5) * 800;
      const allow = rnd() < 0.2;
      const r = batteryStep(p, e, req, { allow_below_floor: allow });
      expect(r.charge_kw >= 0 && r.discharge_kw >= 0).toBe(true);
      expect(r.charge_kw > 0 && r.discharge_kw > 0).toBe(false);
      expect(r.charge_kw).toBeLessThanOrEqual(p.kw + 1e-12);
      expect(r.discharge_kw).toBeLessThanOrEqual(p.kw + 1e-12);
      // AC in - AC out = change in stored energy + loss
      expect(Math.abs(r.charge_kw - r.discharge_kw - (r.e_kwh_next - e) - r.loss_kwh)).toBeLessThan(1e-9);
      expect(r.loss_kwh).toBeGreaterThanOrEqual(-1e-12);
      expect(r.e_kwh_next).toBeGreaterThanOrEqual(p.e_min_kwh - 1e-9);
      expect(r.e_kwh_next).toBeLessThanOrEqual(p.e_max_kwh + 1e-9);
      if (!allow) expect(r.e_kwh_next).toBeGreaterThanOrEqual(Math.min(e, p.e_floor_kwh) - 1e-9);
      e = r.e_kwh_next;
    }
  });
  it('is pure: params are not mutated and the same input gives the same output', () => {
    const p = Object.freeze(makeBatteryParams(base));
    const a = batteryStep(p, 500, -120);
    const b = batteryStep(p, 500, -120);
    expect(a).toEqual(b);
  });
});

describe('degradation', () => {
  it('zero cycling: SOH after 10 years = 1 - 0.015 x 10 (REQ-ENG-06 AC2)', () => {
    let soh = 1;
    for (let y = 1; y <= 10; y += 1) soh = degradeBattery({ soh_prev: soh, fec_year: 0, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh;
    expect(Math.abs(soh - (1 - 0.015 * 10))).toBeLessThan(1e-9);
  });
  it('hand calc: 365 FEC/yr. Per year fade = 0.015 + 365 x 0.000035 = 0.027775; year 5 SOH = 0.861125', () => {
    let soh = 1;
    const series = [];
    for (let y = 1; y <= 5; y += 1) {
      soh = degradeBattery({ soh_prev: soh, fec_year: 365, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh;
      series.push(soh);
    }
    expect(Math.abs(series[0] - 0.972225)).toBeLessThan(1e-12);
    expect(Math.abs(series[4] - 0.861125)).toBeLessThan(1e-9);
  });
  it('SOH never goes below 0', () => {
    expect(degradeBattery({ soh_prev: 0.01, fec_year: 1000, calendar_per_yr: 0.5, cycle_per_fec: 0.01 }).soh).toBe(0);
  });
  it('replacementYears: first year strictly below 0.80, with the caller resetting to 1 after each trigger', () => {
    // 365 FEC/yr: 1 - 0.027775 y < 0.8 first at y = 8 (0.7778); after reset, the next trigger is year 16.
    let soh = 1;
    const series = [];
    for (let y = 1; y <= 20; y += 1) {
      soh = degradeBattery({ soh_prev: soh, fec_year: 365, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh;
      series.push(soh);
      if (soh < 0.8) soh = 1;
    }
    expect(replacementYears({ soh_by_year: series, replace_soh: 0.8 })).toEqual([8, 16]);
    expect(replacementYears({ soh_by_year: [0.8, 0.81], replace_soh: 0.8 })).toEqual([]); // not strictly below
    expect(replacementYears({ soh_by_year: [], replace_soh: 0.8 })).toEqual([]);
  });
  it('equivalentFullCycles = stored discharge throughput / usable', () => {
    const eta = Math.sqrt(0.88);
    expect(equivalentFullCycles({ discharge_kwh_ac: 1000 * eta * 300, eta_d: eta, kwh_usable: 1000 })).toBeCloseTo(300, 9);
    expect(equivalentFullCycles({ discharge_kwh_ac: 5, eta_d: eta, kwh_usable: 0 })).toBe(0);
  });
  it('a full-day cycling simulation counts FEC consistently with degradation (year-10 capacity < year-1)', () => {
    const p = makeBatteryParams(base);
    let e = p.e_min_kwh;
    let dis = 0;
    for (let day = 0; day < 365; day += 1) {
      e = batteryStep(p, e, -250 * 4).e_kwh_next; // charge, one hour at power limit
      for (let h = 0; h < 4; h += 1) { const r = batteryStep(p, e, 250); e = r.e_kwh_next; dis += r.discharge_kw; }
    }
    const fec = equivalentFullCycles({ discharge_kwh_ac: dis, eta_d: p.eta_d, kwh_usable: 1000 });
    expect(fec).toBeGreaterThan(0);
    const soh = degradeBattery({ soh_prev: 1, fec_year: fec, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh;
    expect(soh).toBeLessThan(1 - 0.015);
  });
});
