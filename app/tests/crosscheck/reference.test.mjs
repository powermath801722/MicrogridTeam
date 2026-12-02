// REFERENCE CROSS-CHECKS: engine vs published or arithmetic reference values. Each block names its source [S##] and H/M/V status.
// Owner: qa-test-engineer (Hana). Traces: REQ-ENG-02, REQ-ENG-05, REQ-ECO-06, REQ-ECO-07, REQ-ENG-07.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PV_PROFILES, getPvProfile } from '../../src/data/pv/index.js';
import { pvHourly, pvDegradationFactor } from '../../src/engine/pv.js';
import { batteryStep, degradeBattery } from '../../src/engine/battery.js';
import { computeEmissions, lbPerMwhToKgPerKwh, galToKgCo2, KG_PER_LB } from '../../src/engine/emissions.js';
import { FEOC_STORAGE_THRESHOLDS } from '../../src/engine/incentives.js';
import { MACRS_5YR_HY } from '../../src/engine/finance.js';
import { battery, genset, sum } from '../helpers/fixtures.mjs';
import { fullLoadKwhPerGal, fuelRateGalPerH } from '../../src/engine/genset.js';
import egrid from '../../src/data/egrid2023.json';

const here = path.dirname(fileURLToPath(import.meta.url));
const close = (a, b, tol) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('PV specific yield vs docs/02 section 2.3 bands [S11 H for the method, bands are M: plausibility only]', () => {
  // Bands (kWh/kWdc/yr, fixed tilt): Southwest 1,600-1,900 ; Florida/Gulf 1,350-1,550 ; Mid-Atlantic 1,150-1,350.
  const bands = { 'fl-tampa-tmy': [1350, 1550], 'md-baltimore-tmy': [1150, 1350], 'az-phoenix-tmy': [1600, 1900] };
  for (const p of PV_PROFILES) {
    it(`${p.id}: annual AC yield per kWdc (dc/ac 1.2, 14 % loss, inverter 0.96) lies in the docs/02 band`, () => {
      const prof = getPvProfile(p.id);
      const o = pvHourly({ profile: prof, kwdc: 100, dc_ac_ratio: 1.2, system_loss: 0.14, inverter_eff: 0.96, degradation_factor: 1 });
      const yieldAc = o.annual_ac_kwh / 100;
      const [lo, hi] = bands[p.id];
      expect(yieldAc, `${p.id} AC yield ${yieldAc.toFixed(0)} kWh/kWdc`).toBeGreaterThanOrEqual(lo);
      expect(yieldAc, `${p.id} AC yield ${yieldAc.toFixed(0)} kWh/kWdc`).toBeLessThanOrEqual(hi);
    });
    it(`${p.id}: 8,760 values, no negatives, zero at local midnight, peak hour near solar noon`, () => {
      const prof = getPvProfile(p.id);
      expect(prof.dc_kwh_per_kwdc).toHaveLength(8760);
      for (let d = 0; d < 365; d++) {
        expect(prof.dc_kwh_per_kwdc[d * 24]).toBe(0);      // 00:00 LST
        expect(prof.dc_kwh_per_kwdc[d * 24 + 1]).toBe(0);  // 01:00 LST
      }
      expect(Math.min(...prof.dc_kwh_per_kwdc)).toBeGreaterThanOrEqual(0);
      // mean hour-of-day of the generation-weighted profile: solar noon in LST is 11-14 (REQ-ENG-01 AC3, DST failure mode)
      let w = 0, wh = 0;
      for (let h = 0; h < 8760; h++) { w += prof.dc_kwh_per_kwdc[h]; wh += prof.dc_kwh_per_kwdc[h] * (h % 24 + 0.5); }
      const centroid = wh / w;
      expect(centroid).toBeGreaterThan(11); expect(centroid).toBeLessThan(14);
    });
  }
  it('docs/02 worked example schema check: capacity factor = ac_annual / (kW x 8760): 4,131 / (4 x 8,760) = 11.79 %', () => {
    // [S11 H] API-docs example (Boulder, 4 kW). Arithmetic only: this checks our CF definition, not PV performance.
    close(4131 / (4 * 8760), 0.1179, 5e-5);
  });
  it('PV degradation: year 11 factor = 1 - 0.005 x 10 = 0.95 [S14 H, median 0.5 %/yr]', () => {
    close(pvDegradationFactor({ year: 11, pv_per_yr: 0.005 }), 0.95, 1e-12);
    close(pvDegradationFactor({ year: 1, pv_per_yr: 0.005 }), 1, 1e-12);
  });
  it('REQ-ENG-02 AC1: annual AC = 100 x kWh/kWdc when the inverter does not clip (dc/ac 0.5 = oversized inverter)', () => {
    const prof = getPvProfile('fl-tampa-tmy');
    const o = pvHourly({ profile: prof, kwdc: 100, dc_ac_ratio: 0.5, system_loss: 0.14, inverter_eff: 1, degradation_factor: 1 });
    close(o.annual_ac_kwh, 100 * sum(prof.dc_kwh_per_kwdc), 1e-6);
  });
});

describe('Battery RTE identities [S38 H: 0.88 AC-AC default, range 0.80-0.92]', () => {
  for (const rte of [0.80, 0.88, 0.92, 1.0]) {
    it(`charge 100 kWh AC then discharge fully: delivered = 100 x ${rte}`, () => {
      const b = battery({ kwh_usable: 1000, kwh_nameplate: 1000, kw: 100, rte_ac: rte });
      const c = batteryStep(b, 0, -100);              // 1 h at 100 kW
      expect(c.charge_kw).toBeCloseTo(100, 12);
      let e = c.e_kwh_next, delivered = 0;
      for (let i = 0; i < 20 && e > 1e-12; i++) { const d = batteryStep(b, e, 100); delivered += d.discharge_kw; e = d.e_kwh_next; }
      close(delivered, 100 * rte, 1e-9);              // RTE applied once, not twice (REQ-ENG-05 AC1)
      close(e, 0, 1e-9);
    });
  }
  it('stored energy after charging 100 kWh AC at RTE 0.81 = 100 x sqrt(0.81) = 90 kWh', () => {
    const b = battery({ kwh_usable: 1000, kwh_nameplate: 1000, kw: 100, rte_ac: 0.81 });
    close(batteryStep(b, 0, -100).e_kwh_next, 90, 1e-9);
  });
  it('AC energy balance per step: charge - discharge = delta stored + loss', () => {
    const b = battery({ kwh_usable: 500, kwh_nameplate: 500, kw: 80, rte_ac: 0.88, soc_min: 0.1 });
    let e = 200;
    for (const req of [-60, -80, 30, 80, 80, -10, 0, 55]) {
      const s = batteryStep(b, e, req);
      close(s.charge_kw - s.discharge_kw, (s.e_kwh_next - e) + s.loss_kwh, 1e-9);
      e = s.e_kwh_next;
    }
  });
  it('degradation, zero cycling: SOH after 10 yr = 1 - 0.015 x 10 = 0.85 [S38 H calendar fade 1.5 %/yr] (REQ-ENG-06 AC2)', () => {
    let soh = 1;
    for (let y = 0; y < 10; y++) soh = degradeBattery({ soh_prev: soh, fec_year: 0, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh;
    close(soh, 0.85, 1e-12);
  });
  it('degradation with cycling: 300 FEC/yr x 0.000035 = 1.05 %/yr on top of 1.5 % [S39 M]', () => {
    close(degradeBattery({ soh_prev: 1, fec_year: 300, calendar_per_yr: 0.015, cycle_per_fec: 0.000035 }).soh, 1 - 0.015 - 0.0105, 1e-12);
  });
});

describe('Genset fuel curve [S21 M HOMER linear curve; docs/05 diesel F0 0.0066, F1 0.068]', () => {
  it('fuel per kWh falls monotonically with load at 25/50/75/100 % and full-load efficiency is 12-16 kWh/gal (REQ-ENG-07 AC1)', () => {
    const g = genset();
    const perKwh = [25, 50, 75, 100].map((p) => fuelRateGalPerH(g, p) / p);
    for (let i = 1; i < perKwh.length; i++) expect(perKwh[i]).toBeLessThan(perKwh[i - 1]);
    // 25 %: (0.66 + 1.70)/25 = 0.0944 ; 50 %: (0.66 + 3.40)/50 = 0.0812 ; 75 %: (0.66 + 5.10)/75 = 0.0768 ; 100 %: 7.46/100 = 0.0746
    [0.0944, 0.0812, 0.0768, 0.0746].forEach((v, i) => close(perKwh[i], v, 1e-9));
    expect(fullLoadKwhPerGal(g)).toBeGreaterThan(12); expect(fullLoadKwhPerGal(g)).toBeLessThan(16);
  });
});

describe('eGRID2023 and unit conversions [S31 H, S56 H]', () => {
  it('lb/MWh -> kg/kWh uses 0.45359237 exactly and /1000 once: FRCC 784.8 lb/MWh = 0.3559793 kg/kWh', () => {
    // 784.8 x 0.45359237 = 355.97929 kg/MWh -> 0.35597929 kg/kWh. A 1,000x slip would give 355.98 or 0.000356.
    expect(KG_PER_LB).toBe(0.45359237);
    close(lbPerMwhToKgPerKwh(784.8), 0.35597929, 1e-8);
    close(lbPerMwhToKgPerKwh(1000), 0.45359237, 1e-12);
  });
  it('bundled table agrees with docs/09 section 9.1 examples (total output): FRCC 784.8, CAMX 430.0, ERCT 736.6, NEWE 543.2, NYUP 242.8, RFCW 916.1, SRMW 1,248.6; US 770.9', () => {
    const t = (k) => egrid.subregions[k].total_output_co2e_lb_per_mwh;
    expect(t('FRCC')).toBe(784.8); expect(t('CAMX')).toBe(430.0); expect(t('ERCT')).toBe(736.6); expect(t('NEWE')).toBe(543.2);
    expect(t('NYUP')).toBe(242.8); expect(t('RFCW')).toBe(916.1); expect(t('SRMW')).toBe(1248.6);
    expect(egrid.us_average.total_output_co2e_lb_per_mwh).toBe(770.9);
  });
  it('non-baseload values listed in docs/09 match: CAMX 961.2, NEWE 889.3, RFCW 1,768.0, SRMW 1,831.1', () => {
    const n = (k) => egrid.subregions[k].nonbaseload_co2e_lb_per_mwh;
    expect(n('CAMX')).toBe(961.2); expect(n('NEWE')).toBe(889.3); expect(n('RFCW')).toBe(1768.0); expect(n('SRMW')).toBe(1831.1);
  });
  it('every subregion has finite positive total output and a number-or-null non-baseload', () => {
    for (const [k, r] of Object.entries(egrid.subregions)) {
      expect(Number.isFinite(r.total_output_co2e_lb_per_mwh) && r.total_output_co2e_lb_per_mwh > 0, k).toBe(true);
      expect(r.nonbaseload_co2e_lb_per_mwh === null || Number.isFinite(r.nonbaseload_co2e_lb_per_mwh), k).toBe(true);
    }
    expect(Object.keys(egrid.subregions).length).toBe(27);
  });
  it('computeEmissions golden: FRCC, 1,000,000 kWh before, 600,000 after, 100 gal diesel', () => {
    // location before = 1,000,000 x 0.35597929 = 355,979.3 kg ; after = 600,000 x 0.35597929 = 213,587.6 kg
    // avoided (non-baseload 984.4 lb/MWh = 0.446526 kg/kWh) = 400,000 x 0.4465... = 178,606.5 kg (400,000 x 0.4465163) ; onsite = 100 gal x 10.2 = 1,020 kg ; net = 177,586.5
    const e = computeEmissions({ egrid, subregion: 'FRCC', import_kwh_before: 1e6, import_kwh_after: 6e5, export_kwh: 0, genset_fuel_gal: 100, diesel_kg_co2_per_gal: 10.2 });
    close(e.location_based.before_kg_co2e, 355979.3, 0.1);
    close(e.location_based.after_kg_co2e, 213587.6, 0.1);
    const nb = 984.4 * 0.45359237 / 1000;
    close(e.avoided.avoided_kg_co2e, 4e5 * nb, 1e-6);
    close(e.avoided.avoided_kg_co2e, 178606.5, 0.1);
    close(e.onsite_combustion_kg_co2, 1020, 1e-9);
    close(e.onsite_before_kg_co2, 0, 1e-12); close(e.onsite_after_kg_co2, 1020, 1e-9); close(e.onsite_delta_kg_co2, 1020, 1e-9);
    close(e.net_reduction_kg_co2e, e.avoided.avoided_kg_co2e - e.onsite_delta_kg_co2, 1e-9); // wave-4 definition: net = avoided - (after - before)
    close(e.net_reduction_kg_co2e, e.avoided.avoided_kg_co2e - 1020, 1e-9);
    expect(e.net_reduction_kg_co2e).toBeLessThan(e.avoided.avoided_kg_co2e);   // REQ-ECO-07 AC3 (extra on-site CO2)
    expect(e.location_based.method_label).toBe('Location-based (eGRID total output)');
    expect(e.avoided.method_label).toBe('Estimated avoided (eGRID non-baseload)');
  });
  it('Ruth F-5: baseline test-run fuel nets out: same genset fuel before and after gives net = avoided; less fuel after gives net > avoided', () => {
    const base = { egrid, subregion: 'FRCC', import_kwh_before: 1e6, import_kwh_after: 6e5, export_kwh: 0, diesel_kg_co2_per_gal: 10.2 };
    const same = computeEmissions({ ...base, genset_fuel_gal: 100, genset_fuel_gal_before: 100 });
    close(same.onsite_delta_kg_co2, 0, 1e-9); close(same.net_reduction_kg_co2e, same.avoided.avoided_kg_co2e, 1e-9);
    const less = computeEmissions({ ...base, genset_fuel_gal: 40, genset_fuel_gal_before: 100 });
    close(less.onsite_delta_kg_co2, -612, 1e-9); close(less.net_reduction_kg_co2e, less.avoided.avoided_kg_co2e + 612, 1e-9);
    const none = computeEmissions({ ...base });
    close(none.net_reduction_kg_co2e, none.avoided.avoided_kg_co2e, 1e-9); // a do-nothing genset change never lowers the net
  });
  it('diesel 10.2 kg CO2/gal [S56 H]: galToKgCo2(1) = 10.2', () => close(galToKgCo2(1), 10.2, 1e-12));
  it('missing or unknown subregion is an error, never a silent average (REQ-ECO-07 AC4)', () => {
    expect(() => computeEmissions({ egrid, subregion: '', import_kwh_before: 1, import_kwh_after: 1 })).toThrow();
    expect(() => computeEmissions({ egrid, subregion: 'ZZZZ', import_kwh_before: 1, import_kwh_after: 1 })).toThrow();
  });
  it('null non-baseload gives avoided.available=false, never the average (REQ-ECO-07 AC5)', () => {
    const fake = { ...egrid, subregions: { X: { name: 'x', total_output_co2e_lb_per_mwh: 800, nonbaseload_co2e_lb_per_mwh: null } } };
    const e = computeEmissions({ egrid: fake, subregion: 'X', import_kwh_before: 100, import_kwh_after: 50 });
    expect(e.avoided.available).toBe(false); expect(e.avoided.avoided_kg_co2e).toBeNull(); expect(e.net_reduction_kg_co2e).toBeNull();
  });
});

describe('Tax constants [S26 H, S29 M, S30 M]', () => {
  it('FEOC storage thresholds 55/60/65/70/75 % (docs/07 section 7.4)', () => {
    expect(FEOC_STORAGE_THRESHOLDS).toEqual({ 2026: 0.55, 2027: 0.60, 2028: 0.65, 2029: 0.70, 2030: 0.75 });
  });
  it('5-year MACRS half-year table 20/32/19.2/11.52/11.52/5.76 % sums to 1 [S30 M; IRS Pub 946 Table A-1]', () => {
    expect(Array.from(MACRS_5YR_HY)).toEqual([0.20, 0.32, 0.192, 0.1152, 0.1152, 0.0576]);
    close(MACRS_5YR_HY.reduce((a, b) => a + b, 0), 1, 1e-12);
  });
});

describe('Hand-checked sample inputs vs docs/artifacts (REQ-DAT-03 AC2)', () => {
  it('the artifact CSV exists for the Bayview golden (guards against a moved docs folder)', () => {
    const csv = path.resolve(here, '../../../docs/artifacts/sample-site-load-8760.csv');
    expect(fs.existsSync(csv)).toBe(true);
  });
});
