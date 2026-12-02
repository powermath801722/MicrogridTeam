// GOLDEN scenarios. Every expected value below is hand-calculated; the arithmetic is in the comments next to it.
// None of the expected numbers were copied from engine output. Owner: qa-test-engineer (Hana).
// Traces: REQ-ECO-02, REQ-ENG-09, REQ-ENG-10, REQ-ENG-02, REQ-ENG-07, REQ-ENG-11, REQ-ENG-12, REQ-ECO-03, REQ-ECO-05, REQ-ECO-06.
import { describe, it, expect } from 'vitest';
import { computeBill } from '../../src/engine/tariff.js';
import { runDispatch } from '../../src/engine/dispatch.js';
import { pvHourly } from '../../src/engine/pv.js';
import { gensetStep, fullLoadKwhPerGal, testSchedule } from '../../src/engine/genset.js';
import { simulateOutages } from '../../src/engine/outage.js';
import { itcRate } from '../../src/engine/incentives.js';
import { npv, irr, simplePayback, discountedPayback, macrsSchedule } from '../../src/engine/finance.js';
import { CAL, N, flatTariff, rateIndexFor, series, battery, genset, sum, max } from '../helpers/fixtures.mjs';

const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const close = (a, b, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('GOLDEN 1: small constant-load case (no DER) [REQ-ECO-02]', () => {
  // Load 100 kW every hour. Tariff: fixed $100/mo, $0.10/kWh, demand $10/kW-month on the month's own peak.
  // January: 31 d x 24 h = 744 h -> 744 x 100 kW = 74,400 kWh -> energy $7,440.00
  //          demand 100 kW x $10 = $1,000.00 ; fixed $100.00 ; total $8,540.00
  // February: 28 x 24 = 672 h -> 67,200 kWh -> $6,720 ; + 1,000 + 100 = $7,820.00
  // Year: 8,760 h x 100 kW = 876,000 kWh -> $87,600 ; demand 12 x 1,000 = $12,000 ; fixed 12 x 100 = $1,200 ; total $100,800.
  const tariff = flatTariff({ exportMode: 'none' });
  const load = series(() => 100);
  const bill = computeBill({ tariff, calendar: CAL, rate_index: rateIndexFor(tariff), import_kw: load, export_kw: new Float64Array(N) });

  it('January and February bills match the hand calculation to the cent', () => {
    close(bill.months[0].energy_usd, 7440, 1e-6);
    close(bill.months[0].facility_demand_usd, 1000, 1e-9);
    close(bill.months[0].total_usd, 8540, 1e-6);
    close(bill.months[1].total_usd, 7820, 1e-6);
  });
  it('every month = 24 h x days x 100 kW x $0.10 + $1,000 + $100', () => {
    for (let m = 0; m < 12; m++) close(bill.months[m].total_usd, DAYS[m] * 24 * 100 * 0.1 + 1000 + 100, 1e-6);
  });
  it('annual bill = $100,800 and demand is billed on each month (12 x $1,000), not the annual peak once', () => {
    close(bill.total_usd, 100800, 1e-5);
    close(bill.demand_usd, 12000, 1e-9);
    close(bill.fixed_usd, 1200, 1e-9);
    close(bill.energy_usd, 87600, 1e-5);
  });
  it('dispatch with no DER passes the load straight to import (balance, no export, no curtail)', () => {
    const r = runDispatch({ calendar: CAL, load_kw: load, pv_ac_kw: new Float64Array(N), battery: null, genset: null,
      rate_index: rateIndexFor(tariff), tariff, dispatch: { peak_shaving: false, allow_export: true, export_cap_kw: null, islanded_strategy: 'LF' },
      test_hours: new Uint8Array(N) });
    close(r.annual.import_kwh, 876000, 1e-6);
    expect(r.annual.export_kwh).toBe(0);
    expect(r.annual.curtailed_kwh).toBe(0);
  });
});

describe('GOLDEN 2: peak shaving with a demand charge [REQ-ENG-10, REQ-ENG-09]', () => {
  // Load: 80 kW every hour except a 200 kW spike at 12:00 each day. No PV.
  // Battery: 100 kW, 400 kWh usable, SOC window 0..1, aux 0, starts full (e0 = e_max).
  // Lowest holdable target T: the spike needs (200 - T) kW from the battery; the battery is power-limited to 100 kW
  // -> T >= 100. Energy: (200-100) x 1 h = 100 kWh/day <= 400 kWh. Recharge: headroom (T - 80) = 20 kW x 23 h = 460 kWh/day >= 100 kWh.
  // So T = 100 kW in every month (to the bisection tolerance).
  // Billed demand: before 200 kW -> $2,000/mo ; after 100 kW -> $1,000/mo ; saving $1,000/mo = $12,000/yr.
  const tariff = flatTariff({ exportMode: 'none' });
  const ri = rateIndexFor(tariff);
  const load = series((h, hod) => (hod === 12 ? 200 : 80));
  const base = { calendar: CAL, load_kw: load, pv_ac_kw: new Float64Array(N), genset: null, rate_index: ri, tariff,
    dispatch: { peak_shaving: true, allow_export: false, export_cap_kw: 0, islanded_strategy: 'LF' }, test_hours: new Uint8Array(N) };
  const billOf = (r) => computeBill({ tariff, calendar: CAL, rate_index: ri, import_kw: r.hourly.grid_import_kw, export_kw: r.hourly.grid_export_kw });

  it('lossless battery (RTE 1): target 100 kW each month, billed demand halves, energy unchanged', () => {
    const r = runDispatch({ ...base, battery: battery({ rte_ac: 1 }) });
    for (let m = 0; m < 12; m++) close(r.target_kw[m], 100, 1e-4);
    const after = billOf(r);
    const before = computeBill({ tariff, calendar: CAL, rate_index: ri, import_kw: load, export_kw: new Float64Array(N) });
    close(before.demand_usd, 24000, 1e-9);   // 12 x 200 kW x $10
    close(after.demand_usd, 12000, 1e-3);    // 12 x 100 kW x $10
    close(before.demand_usd - after.demand_usd, 12000, 1e-3);
    // Energy: 365 x (23 x 80 + 200) = 365 x 2,040 = 744,600 kWh, same before and after (no losses)
    close(r.annual.import_kwh, 744600, 1e-3);
    close(max(r.hourly.grid_import_kw), 100, 1e-4);
  });

  it('lossy battery (RTE 0.81, eta 0.9 each way): extra import = 365 x 100 x (1/0.81 - 1) = 8,561.73 kWh', () => {
    // Each day 100 kWh AC leaves the battery (111.11 kWh stored), recharge needs 111.11 / 0.9 = 123.457 kWh AC.
    // Loss per day = 123.457 - 100 = 23.457 kWh ; x 365 = 8,561.73 kWh. Recharge needs 6.2 h at 20 kW, fits in 11 h before midnight.
    const r = runDispatch({ ...base, battery: battery({ rte_ac: 0.81 }) });
    const expectedExtra = 365 * 100 * (1 / 0.81 - 1);
    close(expectedExtra, 8561.73, 0.01);
    close(r.annual.import_kwh - 744600, expectedExtra, 0.5);
  });
});

describe('GOLDEN 3: PV-only case [REQ-ENG-02, REQ-ENG-09]', () => {
  // PV 50 kW AC for hours 8..15 (8 h) every day; load 40 kW flat; no battery; net billing export $0.045/kWh.
  // Per day: PV 8 x 50 = 400 kWh ; load 24 x 40 = 960 kWh ; direct use 8 x 40 = 320 ; export 8 x 10 = 80 ; import 960 - 320 = 640.
  // Year: PV 146,000 ; export 29,200 ; import 233,600 ; curtail 0.
  // Bill after = 233,600 x 0.10 = 23,360 energy ; demand 40 kW x 10 x 12 = 4,800 (peak is at night) ; fixed 1,200 ; export credit 29,200 x 0.045 = 1,314
  //            = 23,360 + 4,800 + 1,200 - 1,314 = 28,046.
  // Bill before = 350,400 x 0.10 = 35,040 + 4,800 + 1,200 = 41,040. Saving = 12,994 (= 116,800 kWh direct x 0.10 + 1,314).
  const tariff = flatTariff({ exportMode: 'net_billing', exportRate: 0.045 });
  const ri = rateIndexFor(tariff);
  const load = series(() => 40);
  const pv = series((h, hod) => (hod >= 8 && hod <= 15 ? 50 : 0));
  const run = (cap) => runDispatch({ calendar: CAL, load_kw: load, pv_ac_kw: pv, battery: null, genset: null, rate_index: ri, tariff,
    dispatch: { peak_shaving: false, allow_export: true, export_cap_kw: cap, islanded_strategy: 'LF' }, test_hours: new Uint8Array(N) });

  it('annual flows match the hand calculation', () => {
    const r = run(null);
    close(r.annual.pv_kwh, 146000, 1e-6);
    close(r.annual.export_kwh, 29200, 1e-6);
    close(r.annual.import_kwh, 233600, 1e-6);
    expect(r.annual.curtailed_kwh).toBe(0);
  });
  it('bill before 41,040, after 28,046, saving 12,994, demand saving 0', () => {
    const r = run(null);
    const bill = computeBill({ tariff, calendar: CAL, rate_index: ri, import_kw: r.hourly.grid_import_kw, export_kw: r.hourly.grid_export_kw });
    const before = computeBill({ tariff, calendar: CAL, rate_index: ri, import_kw: load, export_kw: new Float64Array(N) });
    close(before.total_usd, 41040, 1e-4);
    close(bill.total_usd, 28046, 1e-4);
    close(before.total_usd - bill.total_usd, 12994, 1e-4);
    close(before.demand_usd - bill.demand_usd, 0, 1e-6);
  });
  it('export cap 0 kW: export 0 and 29,200 kWh curtailed (REQ-ENG-09 AC2)', () => {
    const r = run(0);
    expect(r.annual.export_kwh).toBe(0);
    close(r.annual.curtailed_kwh, 29200, 1e-6);
  });
  it('pvHourly: 100 kWdc, dc/ac 1.2, inverter 0.96: 0.6 -> 57.6 kW ; 0.9 -> clipped to 83.333 kW', () => {
    // profile value v kWh/kWdc (already net of 14 % loss) -> dc = 100 v ; ac = min(0.96 dc, 100/1.2 = 83.333)
    // v = 0.6: dc 60 -> ac 57.6 ; v = 0.9: dc 90 -> 86.4 -> clipped 83.3333 ; clipped energy that hour = 3.0667 kWh
    const prof = { id: 'qa', label: 'qa', dc_kwh_per_kwdc: new Array(N).fill(0), system_loss_applied: 0.14, inverter_eff: 0.96 };
    prof.dc_kwh_per_kwdc[10] = 0.6; prof.dc_kwh_per_kwdc[11] = 0.9;
    const o = pvHourly({ profile: prof, kwdc: 100, dc_ac_ratio: 1.2, system_loss: 0.14, inverter_eff: 0.96, degradation_factor: 1 });
    close(o.ac_kw[10], 57.6, 1e-9);
    close(o.ac_kw[11], 100 / 1.2, 1e-9);
    close(o.inverter_kwac, 100 / 1.2, 1e-9);
    close(o.clipped_kwh, 86.4 - 100 / 1.2, 1e-9);
  });
});

describe('GOLDEN 4: genset minimum load, fuel curve and tank [REQ-ENG-07]', () => {
  // Rated 100 kW, min ratio 0.30 -> P_min 30 kW. Fuel F = 0.0066 x 100 + 0.068 x P = 0.66 + 0.068 P gal/h.
  const g = genset();
  it('request 10 kW (LF) -> runs at the 30 kW floor: fuel 0.66 + 2.04 = 2.70 gal, 20 kW surplus', () => {
    const s = gensetStep(g, 500, 10, 'LF');
    close(s.p_kw, 30); close(s.fuel_used_gal, 2.7, 1e-9); close(s.excess_kw, 20); close(s.fuel_gal_next, 497.3, 1e-9);
  });
  it('request 50 kW -> 50 kW: 0.66 + 3.40 = 4.06 gal ; request 150 kW -> rated 100 kW: 0.66 + 6.80 = 7.46 gal', () => {
    close(gensetStep(g, 500, 50, 'LF').fuel_used_gal, 4.06, 1e-9);
    const s = gensetStep(g, 500, 150, 'LF');
    close(s.p_kw, 100); close(s.fuel_used_gal, 7.46, 1e-9); close(s.excess_kw, 0);
  });
  it('full-load efficiency = 100 / 7.46 = 13.405 kWh/gal, inside the 12-16 band of REQ-ENG-07 AC1', () => {
    close(fullLoadKwhPerGal(g), 100 / 7.46, 1e-9);
  });
  it('tank limits: 3.0 gal supports the 2.70 gal floor hour; 2.0 gal would need P = (2.0-0.66)/0.068 = 19.7 kW < 30 -> off', () => {
    expect(gensetStep(g, 3.0, 10, 'LF').p_kw).toBeCloseTo(30, 9);
    const dead = gensetStep(g, 2.0, 10, 'LF');
    expect(dead.p_kw).toBe(0); expect(dead.running).toBe(false); expect(dead.fuel_used_gal).toBe(0);
    expect(gensetStep(g, 0.5, 10, 'LF').p_kw).toBe(0);
  });
  it('cycle charging runs at rated whenever it runs: request 10 kW -> 100 kW, 90 kW surplus', () => {
    const s = gensetStep(g, 500, 10, 'CC');
    close(s.p_kw, 100); close(s.excess_kw, 90);
  });
  it('52 h/yr test schedule = 52 Wednesday 10:00 hours', () => {
    const t = testSchedule({ calendar: CAL, test_hours_per_yr: 52 });
    expect(sum(t)).toBe(52);
    for (let h = 0; h < N; h++) if (t[h]) { expect(CAL.weekday[h]).toBe(3); expect(CAL.hour_of_day[h]).toBe(10); }
  });
});

describe('GOLDEN 5: outage that starts with a depleted battery [REQ-ENG-11, REQ-ENG-12]', () => {
  // Critical load 50 kW flat, no PV, no genset. Battery 100 kW, 200 kWh usable, SOC window 0..1, lossless (eta 1).
  // Stored energy at the start of each hour: 200 kWh, except hour 100 where it is only 50 kWh (depleted).
  // D = 4 h outage:  start with 200 kWh: 4 h x 50 kW = 200 kWh -> survives exactly 4 h.
  //                  start at hour 100 with 50 kWh: 1 h x 50 = 50 kWh -> survives 1 h, fails in hour 2.
  // fraction survived = 8,759 / 8,760 ; worst start hour = 100 ; worst survived hours = 1 ; starts evaluated = 8,760.
  const bat = battery({ kwh_usable: 200, kwh_nameplate: 200, kw: 100, rte_ac: 1 });
  const e_start = series(() => 200); e_start[100] = 50;
  const common = { pv_ac_kw: new Float64Array(N), critical_kw: series(() => 50), fuel_start_gal: new Float64Array(N), battery: bat, genset: null, strategy: 'LF' };
  it('depleted start is honoured, not reset to 100 % SOC', () => {
    const o = simulateOutages({ ...common, e_start_kwh: e_start, duration_h: 4 });
    expect(o.starts_evaluated).toBe(8760);
    close(o.fraction_survived, 8759 / 8760, 1e-12);
    expect(o.worst_start_hour).toBe(100);
    expect(o.worst_survived_h).toBe(1);
    expect(o.survival_by_duration).toHaveLength(336);
    close(o.survival_by_duration[0], 1, 1e-12);          // 1 h: everyone survives
    close(o.survival_by_duration[1], 8759 / 8760, 1e-12); // 2 h: hour-100 start fails
    close(o.fraction_survived, o.survival_by_duration[3], 1e-12); // REQ-ENG-12 AC1
  });
  it('a 5 h outage from a full 200 kWh battery fails for every start (200 kWh / 50 kW = 4 h)', () => {
    const full = series(() => 200);
    const o = simulateOutages({ ...common, e_start_kwh: full, duration_h: 5 });
    expect(o.fraction_survived).toBe(0);
  });
  it('RTE 0.81 (eta 0.9): 200 kWh stored delivers 180 kWh = 3.6 h -> survives 3 h, not 4 h', () => {
    const lossy = battery({ kwh_usable: 200, kwh_nameplate: 200, kw: 100, rte_ac: 0.81 });
    const o = simulateOutages({ ...common, battery: lossy, e_start_kwh: series(() => 200), duration_h: 4 });
    close(o.survival_by_duration[2], 1, 1e-12);
    close(o.survival_by_duration[3], 0, 1e-12);
  });
  it('no battery, no PV, no genset: survival 0 % (REQ-ENG-11 AC4)', () => {
    const o = simulateOutages({ ...common, battery: null, e_start_kwh: new Float64Array(N), duration_h: 24 });
    expect(o.fraction_survived).toBe(0);
  });
});

describe('GOLDEN 6: ITC date gates, post-OBBBA [REQ-ECO-03, REQ-ECO-04] (S26 H, S27 H, S29 M)', () => {
  const base = { pwa: true, feoc_attested: true, domestic_content: false, under_1mwac: false };
  const solar = (boc, pis, extra = {}) => itcRate({ tech: 'solar', begin_construction: boc, placed_in_service: pis, ...base, ...extra });
  const storage = (boc, pis, extra = {}) => itcRate({ tech: 'storage', begin_construction: boc, placed_in_service: pis, ...base, ...extra });
  // Rule table (docs/07 section 7.4): solar = 0 if BOC > 2026-07-04 AND PIS > 2027-12-31; BOC >= 2026-01-01 needs FEOC; PWA -> 30 %.
  it.each([
    ['solar, BOC 2026-09-01, PIS 2027-12-31 (last allowed day), PWA, FEOC', () => solar('2026-09-01', '2027-12-31'), 0.3],
    ['solar, BOC 2026-09-01, PIS 2028-01-01 (one day late)', () => solar('2026-09-01', '2028-01-01'), 0],
    ['solar, BOC 2026-09-01, PIS 2028-03-01', () => solar('2026-09-01', '2028-03-01'), 0],
    ['solar, BOC 2026-07-04 (last safe BOC), PIS 2029', () => solar('2026-07-04', '2029-06-30'), 0.3],
    ['solar, BOC 2026-07-05 (one day late), PIS 2029', () => solar('2026-07-05', '2029-06-30'), 0],
    ['solar, BOC 2026-07-05, PIS 2027-12-31', () => solar('2026-07-05', '2027-12-31'), 0.3],
    ['storage, BOC 2026-09-01, PIS 2028 (not hit by the solar termination)', () => storage('2026-09-01', '2028-06-30').rate, null],
    ['solar, BOC 2025-12-31, no FEOC attestation (pre-2026 BOC needs none)', () => solar('2025-12-31', '2027-06-30', { feoc_attested: false }), 0.3],
    ['solar, BOC 2026-01-01, FEOC not attested', () => solar('2026-01-01', '2027-06-30', { feoc_attested: false }), 0],
    ['storage, BOC 2026-09-01, FEOC not attested', () => storage('2026-09-01', '2028-06-30', { feoc_attested: false }), 0],
    ['solar, missing BOC', () => solar(null, '2027-06-30'), 0],
    ['solar, missing PIS', () => solar('2026-01-01', null), 0],
    ['storage, BOC 2034-01-01 (phase-down not modelled, returns 0 + verify)', () => storage('2034-01-01', '2035-06-30'), 0],
    ['solar, no PWA, >= 1 MWac, base rate 6 %', () => solar('2026-02-01', '2027-06-30', { pwa: false }), 0.06],
    ['solar, no PWA but < 1 MWac -> 30 %', () => solar('2026-02-01', '2027-06-30', { pwa: false, under_1mwac: true }), 0.3],
  ])('%s', (_label, fn, expected) => {
    const out = fn();
    const rate = typeof out === 'number' ? out : out.rate;
    if (expected === null) expect(rate).toBeGreaterThan(0);
    else close(rate, expected, 1e-12);
  });
  it('the solar line always asks for the deadline banner; missing dates give a warning, not a silent 0', () => {
    expect(solar('2026-09-01', '2027-12-31').deadline_banner).toBe(true);
    const miss = solar(null, null);
    expect(miss.rate).toBe(0);
    expect(miss.warnings.length).toBeGreaterThan(0);
  });
  it('MACRS: capex 1,000,000, ITC 300,000 -> basis 850,000 ; year-1 deduction 20 % = 170,000 ; sum of schedule = 850,000', () => {
    // basis = 1,000,000 - 0.5 x 300,000 = 850,000 ; 5-yr half-year MACRS 20/32/19.2/11.52/11.52/5.76 %
    const sched = macrsSchedule({ basis_usd: 850000, horizon_years: 25, bonus_enabled: false });
    const arr = Array.from(sched); // index 0 = construction year (0), index k = project year k
    close(arr[0], 0, 1e-12);
    close(arr[1], 170000, 1e-6);
    close(arr[2], 272000, 1e-6);   // 32 %
    close(arr.reduce((a, b) => a + b, 0), 850000, 1e-6);
  });
});

describe('GOLDEN 7: textbook NPV, IRR and payback [REQ-ECO-06]', () => {
  // Flows -1000, 400, 400, 400 at 10 %: annuity factor (1 - 1.1^-3)/0.1 = 2.486852 -> NPV = -1000 + 400 x 2.486852 = -5.2592.
  // IRR solves annuity(r, 3) = 2.5 -> r = 9.70 % (annuity(0.097,3) = 2.49997). Simple payback 1000/400 = 2.5 yr.
  // Discounted PV of years 1-3 = 363.64 + 330.58 + 300.53 = 994.74 < 1000 -> never pays back within the horizon.
  const f = [-1000, 400, 400, 400];
  it('NPV = -5.2592', () => close(npv(0.1, f), -1000 + 400 * ((1 - Math.pow(1.1, -3)) / 0.1), 1e-9));
  it('NPV -5.2592 literal', () => close(npv(0.1, f), -5.2592, 1e-3));
  it('IRR 9.70 % and NPV(IRR) = 0', () => { const r = irr(f); expect(r).toBeGreaterThan(0.0969); expect(r).toBeLessThan(0.0971); close(npv(r, f), 0, 1e-6); });
  it('paybacks: simple 2.5 yr, discounted never', () => { close(simplePayback(f), 2.5, 1e-12); expect(discountedPayback(0.1, f)).toBeNull(); });
  it('[-1000, 500, 500, 500]: NPV@10 % = 243.43 ; discounted payback = 2 + (1000-867.77)/375.66 = 2.352', () => {
    const g = [-1000, 500, 500, 500];
    close(npv(0.1, g), 243.426, 1e-3);
    close(discountedPayback(0.1, g), 2 + (1000 - (500 / 1.1 + 500 / 1.21)) / (500 / 1.331), 1e-9);
    close(discountedPayback(0.1, g), 2.352, 1e-3);
  });
  it('[-100, 110]: IRR exactly 10 %', () => close(irr([-100, 110]), 0.1, 1e-9));
  it('all-negative flows: IRR null, payback null (REQ-ECO-06 AC2)', () => { expect(irr([-100, -5, -5])).toBeNull(); expect(simplePayback([-100, -5, -5])).toBeNull(); });
  it('rate 0: NPV = sum of flows (AC4)', () => close(npv(0, f), 200, 1e-12));
});
