// Unit tests for genset.js (REQ-ENG-07, REQ-ENG-08).
import { describe, it, expect } from 'vitest';
import {
  makeGensetParams, fuelRateGalPerH, fullLoadKwhPerGal, gensetStep, gensetMayRun, testSchedule, gensetWarnings,
  runHoursWarnings,
} from './genset.js';

const cfg = {
  rated_kw: 150, tank_gal: 500, fuel: 'diesel', f0_gal_per_h_per_kw: 0.0066, f1_gal_per_kwh: 0.068,
  min_load_ratio: 0.30, dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false,
  spinning_reserve_fraction: 0.10, test_hours_per_yr: 52,
};

// 2025 calendar fixture built by arithmetic only: Jan 1 2025 is a Wednesday (weekday 3).
function fixtureCalendar() {
  const weekday = new Uint8Array(8760), hour_of_day = new Uint8Array(8760);
  for (let h = 0; h < 8760; h += 1) { weekday[h] = (3 + Math.floor(h / 24)) % 7; hour_of_day[h] = h % 24; }
  return { year: 2025, weekday, hour_of_day };
}

describe('fuel curve', () => {
  const p = makeGensetParams(cfg);
  it('F = F0*Y + F1*P; zero when off', () => {
    expect(fuelRateGalPerH(p, 0)).toBe(0);
    expect(fuelRateGalPerH(p, 150)).toBeCloseTo(0.0066 * 150 + 0.068 * 150, 12); // 11.19 gal/h
    expect(fuelRateGalPerH(p, 75)).toBeCloseTo(0.99 + 5.1, 12);
  });
  it('fuel per kWh decreases monotonically at 25/50/75/100 % load (REQ-ENG-07 AC1)', () => {
    const per = [0.25, 0.5, 0.75, 1].map((f) => fuelRateGalPerH(p, f * 150) / (f * 150));
    for (let i = 1; i < per.length; i += 1) expect(per[i]).toBeLessThan(per[i - 1]);
  });
  it('full-load efficiency is within 12-16 kWh/gal', () => {
    const k = fullLoadKwhPerGal(p);
    expect(k).toBeGreaterThan(12);
    expect(k).toBeLessThan(16);
    expect(k).toBeCloseTo(150 / 11.19, 9); // 13.405
  });
});

describe('gensetStep', () => {
  const p = makeGensetParams(cfg);
  it('LF: tracks the request between min and rated; excess only from the minimum-load floor', () => {
    const a = gensetStep(p, 500, 100, 'LF');
    expect(a.p_kw).toBe(100);
    expect(a.excess_kw).toBe(0);
    expect(a.fuel_used_gal).toBeCloseTo(0.99 + 6.8, 12);
    expect(a.fuel_gal_next).toBeCloseTo(500 - a.fuel_used_gal, 12);
    expect(a.running).toBe(true);
    const lo = gensetStep(p, 500, 10, 'LF'); // below min -> run at p_min = 45, excess 35
    expect(lo.p_kw).toBeCloseTo(45, 12);
    expect(lo.excess_kw).toBeCloseTo(35, 12);
    const hi = gensetStep(p, 500, 400, 'LF'); // above rated -> capped
    expect(hi.p_kw).toBe(150);
    expect(hi.excess_kw).toBe(0);
  });
  it('CC: runs at rated when there is demand, excess charges the battery', () => {
    const r = gensetStep(p, 500, 60, 'CC');
    expect(r.p_kw).toBe(150);
    expect(r.excess_kw).toBe(90);
  });
  it('request <= 0: does not run (no economic dispatch from the step)', () => {
    expect(gensetStep(p, 500, 0, 'LF')).toEqual({ p_kw: 0, fuel_used_gal: 0, fuel_gal_next: 500, running: false, excess_kw: 0 });
    expect(gensetStep(p, 500, -5, 'CC').running).toBe(false);
  });
  it('minimum-load rule: p is never in (0, p_min) (property over a request sweep)', () => {
    for (let req = 0.5; req <= 300; req += 0.5) {
      for (const s of ['LF', 'CC']) {
        const r = gensetStep(p, 500, req, s);
        expect(r.p_kw === 0 || (r.p_kw >= p.p_min_kw - 1e-12 && r.p_kw <= 150 + 1e-12)).toBe(true);
      }
    }
  });
  it('below-minimum-load refusal: tank that cannot support p_min gives p = 0 and keeps the fuel', () => {
    // p_min = 45 kW burns 0.99 + 3.06 = 4.05 gal/h
    const r = gensetStep(p, 4.0, 45, 'LF');
    expect(r.p_kw).toBe(0);
    expect(r.running).toBe(false);
    expect(r.fuel_used_gal).toBe(0);
    expect(r.fuel_gal_next).toBe(4.0);
  });
  it('tank-limited: output is reduced to what the fuel supports (still >= p_min), tank ends at 0', () => {
    const r = gensetStep(p, 8.0, 150, 'LF'); // (8 - 0.99)/0.068 = 103.088 kW
    expect(r.p_kw).toBeCloseTo((8 - 0.99) / 0.068, 9);
    expect(r.fuel_used_gal).toBeCloseTo(8, 9);
    expect(r.fuel_gal_next).toBe(0);
  });
  it('fuel exhaustion over a long outage: cumulative fuel <= tank, output 0 after depletion (REQ-ENG-07 AC3)', () => {
    let fuel = 500, cum = 0, empty_seen = false, hours_run = 0;
    for (let h = 0; h < 200; h += 1) {
      const r = gensetStep(p, fuel, 100, 'LF');
      cum += r.fuel_used_gal;
      fuel = r.fuel_gal_next;
      expect(cum).toBeLessThanOrEqual(500 + 1e-9);
      expect(fuel).toBeGreaterThanOrEqual(0);
      if (r.p_kw > 0) hours_run += 1;
      if (empty_seen) expect(r.p_kw).toBe(0);
      if (r.p_kw === 0) empty_seen = true;
    }
    expect(empty_seen).toBe(true);
    expect(hours_run).toBe(64); // 500 / 7.79 = 64.18 h at 100 kW, then the remainder (1.4 gal) cannot hold p_min
  });
  it('fuel balance: used = rate(p) x 1 h', () => {
    for (const req of [50, 80, 120, 150]) {
      const r = gensetStep(p, 300, req, 'LF');
      expect(r.fuel_used_gal).toBeCloseTo(fuelRateGalPerH(p, r.p_kw), 12);
      expect(r.fuel_gal_next + r.fuel_used_gal).toBeCloseTo(300, 12);
    }
  });
  it('no genset: always idle', () => {
    const none = makeGensetParams({ ...cfg, rated_kw: 0, tank_gal: 0 });
    expect(gensetStep(none, 0, 100, 'LF').p_kw).toBe(0);
    expect(gensetMayRun(none, { islanded: true })).toBe(false);
  });
});

describe('params, permit and run-hours', () => {
  it('requires a tank when rated_kw > 0 (REQ-ENG-07 AC4)', () => {
    expect(() => makeGensetParams({ ...cfg, tank_gal: 0 })).toThrow();
  });
  it('emergency-only default: may run only islanded or in test hours (REQ-ENG-08 AC1)', () => {
    const p = makeGensetParams(cfg);
    expect(p.economic_allowed).toBe(false);
    expect(gensetMayRun(p, { islanded: false, is_test_hour: false })).toBe(false);
    expect(gensetMayRun(p, { islanded: true })).toBe(true);
    expect(gensetMayRun(p, { is_test_hour: true })).toBe(true);
  });
  it('economic mode needs the Tier 4 permit flag and carries the AHJ warning (REQ-NEG-06)', () => {
    expect(() => makeGensetParams({ ...cfg, dispatch_mode: 'economic' })).toThrow();
    const p = makeGensetParams({ ...cfg, dispatch_mode: 'economic', permit_non_emergency_tier4: true });
    expect(p.economic_allowed).toBe(true);
    expect(gensetMayRun(p, {})).toBe(true);
    expect(gensetWarnings(p).map((w) => w.code)).toContain('PERMIT_AHJ_CONFIRM');
    expect(gensetWarnings(makeGensetParams(cfg))).toEqual([]);
  });
  it('run-hours limits per 40 CFR 60 IIII [S35]', () => {
    expect(gensetWarnings(makeGensetParams({ ...cfg, test_hours_per_yr: 120 })).map((w) => w.code)).toContain('TEST_HOURS_LIMIT');
    expect(runHoursWarnings({ test_hours: 52, non_emergency_hours: 0 })).toEqual([]);
    expect(runHoursWarnings({ test_hours: 52, non_emergency_hours: 60 }).map((w) => w.code))
      .toEqual(['TEST_HOURS_LIMIT', 'NON_EMERGENCY_HOURS_LIMIT']);
  });
});

describe('testSchedule', () => {
  const cal = fixtureCalendar();
  it('52 h/yr: 52 distinct Wednesday-10:00 hours, one per week', () => {
    const s = testSchedule({ calendar: cal, test_hours_per_yr: 52 });
    expect(s).toBeInstanceOf(Uint8Array);
    expect(s.length).toBe(8760);
    let n = 0;
    for (let h = 0; h < 8760; h += 1) if (s[h]) { n += 1; expect(cal.weekday[h]).toBe(3); expect(cal.hour_of_day[h]).toBe(10); }
    expect(n).toBe(52);
  });
  it('0 h gives all zeros; 100 h gives 100 using extra Wednesday hours; deterministic', () => {
    expect(testSchedule({ calendar: cal, test_hours_per_yr: 0 }).every((v) => v === 0)).toBe(true);
    const a = testSchedule({ calendar: cal, test_hours_per_yr: 100 });
    expect(a.reduce((x, y) => x + y, 0)).toBe(100);
    expect(Array.from(a)).toEqual(Array.from(testSchedule({ calendar: cal, test_hours_per_yr: 100 })));
  });
});

describe('REG Grace F-07 NFPA 110 class tank hours', () => {
  // F(150) = 0.0066*150 + 0.068*150 = 11.19 gal/h ; 500 gal -> 44.68 h
  it('REG F-07 warns when rated-load run hours < Class', () => {
    const p = makeGensetParams({ ...cfg, nfpa110_class: 72 });
    const w = gensetWarnings(p).find((x) => x.code === 'GENSET_TANK_BELOW_NFPA110_CLASS');
    expect(w).toBeTruthy();
    expect(w.message).toContain('44.7 h');
    expect(w.message).toContain('PE/AHJ');
  });
  it('REG F-07 no warning when class absent or tank sufficient', () => {
    expect(gensetWarnings(makeGensetParams(cfg))).toEqual([]);
    expect(gensetWarnings(makeGensetParams({ ...cfg, nfpa110_class: 24 }))).toEqual([]);
    expect(gensetWarnings(makeGensetParams({ ...cfg, nfpa110_class: 'bogus' }))).toEqual([]);
  });
  it('REG F-07 critical-load check: 500 gal at 30 kW = 500/(0.99+2.04)=165 h passes Class 96 though rated fails', () => {
    const p = makeGensetParams({ ...cfg, nfpa110_class: 96 });
    const w = gensetWarnings(p, { critical_kw: 60 }).find((x) => x.code === 'GENSET_TANK_BELOW_NFPA110_CLASS');
    expect(w.message).toContain('rated load');
    expect(w.message).not.toContain('design critical load');
    const big = makeGensetParams({ ...cfg, tank_gal: 1000, nfpa110_class: 96 });
    expect(gensetWarnings(big, { critical_kw: 150 }).length).toBe(1); // 89.4 h at 150 kW
    expect(gensetWarnings(big, { critical_kw: 60 }).length).toBe(1); // rated still short
  });
});

describe('REG Grace F-08 permit wording', () => {
  it('REG F-08 air permit/run-hours -> air regulator; operating mode -> AHJ', () => {
    const e = makeGensetParams({ ...cfg, dispatch_mode: 'economic', permit_non_emergency_tier4: true, test_hours_per_yr: 120 });
    const ws = gensetWarnings(e);
    const permit = ws.find((x) => x.code === 'PERMIT_AHJ_CONFIRM').message;
    expect(permit).toMatch(/air regulator/);
    expect(permit).toMatch(/AHJ/);
    expect(ws.find((x) => x.code === 'TEST_HOURS_LIMIT').message).toMatch(/air regulator/);
    expect(runHoursWarnings({ test_hours: 10, non_emergency_hours: 60 }).every((x) => /air regulator/.test(x.message))).toBe(true);
  });
});
