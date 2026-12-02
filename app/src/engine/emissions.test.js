// Colocated tests for emissions.js and src/data/egrid2023.json (owner: tariff-incentive-analyst).
import { describe, it, expect } from 'vitest';
import egrid from '../data/egrid2023.json';
import { scanBanned } from '../content/banned.js';
import { computeEmissions, emissionsWarnings, lbPerMwhToKgPerKwh, galToKgCo2, EMISSIONS_LABELS, assertLabelsClean, KG_PER_LB } from './emissions.js';

describe('unit conversions (docs/09 §9.4)', () => {
  it('lb/MWh → kg/kWh uses 0.45359237 and ÷1000 (REQ-ECO-07 AC1)', () => {
    expect(KG_PER_LB).toBe(0.45359237);
    expect(lbPerMwhToKgPerKwh(1000)).toBeCloseTo(0.45359237, 15);
    expect(lbPerMwhToKgPerKwh(784.8)).toBeCloseTo(0.35597929, 8); // 784.8 × 0.45359237 / 1000
    // 1 MWh at FRCC = 784.8 lb = 355.979... kg (not 355,979 kg, not 784.8 kg)
    expect(1000 * lbPerMwhToKgPerKwh(784.8)).toBeCloseTo(355.979292, 5);
  });
  it('gal → kg CO2 at 10.2 kg/gal [S56 H]', () => {
    expect(galToKgCo2(1)).toBe(10.2);
    expect(galToKgCo2(100)).toBeCloseTo(1020, 9);
    expect(galToKgCo2(10, 5)).toBe(50);
  });
});

describe('egrid2023.json [S31 H]', () => {
  it('matches every value in docs/09 §9.1', () => {
    const t = egrid.subregions;
    expect(t.FRCC.total_output_co2e_lb_per_mwh).toBe(784.8);
    expect(t.CAMX.total_output_co2e_lb_per_mwh).toBe(430.0);
    expect(t.CAMX.nonbaseload_co2e_lb_per_mwh).toBe(961.2);
    expect(t.ERCT.total_output_co2e_lb_per_mwh).toBe(736.6);
    expect(t.NEWE.total_output_co2e_lb_per_mwh).toBe(543.2);
    expect(t.NEWE.nonbaseload_co2e_lb_per_mwh).toBe(889.3);
    expect(t.NYUP.total_output_co2e_lb_per_mwh).toBe(242.8);
    expect(t.RFCW.total_output_co2e_lb_per_mwh).toBe(916.1);
    expect(t.RFCW.nonbaseload_co2e_lb_per_mwh).toBe(1768.0);
    expect(t.SRMW.total_output_co2e_lb_per_mwh).toBe(1248.6);
    expect(t.SRMW.nonbaseload_co2e_lb_per_mwh).toBe(1831.1);
    expect(egrid.us_average.total_output_co2e_lb_per_mwh).toBe(770.9);
  });
  it('has all 27 eGRID2023 subregions with finite factors and a source', () => {
    const keys = Object.keys(egrid.subregions);
    expect(keys.length).toBe(27);
    expect(egrid.source).toBe('S31');
    expect(egrid.unit).toBe('lb/MWh');
    for (const k of keys) {
      const r = egrid.subregions[k];
      expect(Number.isFinite(r.total_output_co2e_lb_per_mwh)).toBe(true);
      expect(r.nonbaseload_co2e_lb_per_mwh === null || Number.isFinite(r.nonbaseload_co2e_lb_per_mwh)).toBe(true);
      expect(['H', 'M', 'V']).toContain(r.status);
    }
  });
});

describe('computeEmissions', () => {
  // FRCC: total 784.8, non-baseload 984.4 lb/MWh. Before 1,000,000 kWh, after 600,000 kWh, export 50,000 kWh, 100 gal diesel.
  const em = computeEmissions({ egrid, subregion: 'FRCC', import_kwh_before: 1e6, import_kwh_after: 6e5, export_kwh: 5e4, genset_fuel_gal: 100, diesel_kg_co2_per_gal: 10.2 });
  it('location-based uses eGRID total output and is labelled', () => {
    expect(em.location_based.method_label).toBe('Location-based (eGRID total output)');
    expect(em.location_based.factor_lb_per_mwh).toBe(784.8);
    expect(em.location_based.before_kg_co2e).toBeCloseTo(1e6 * 0.7848 * 0.45359237, 6); // 355,979.29 kg
    expect(em.location_based.after_kg_co2e).toBeCloseTo(6e5 * 0.7848 * 0.45359237, 6);
  });
  it('avoided uses non-baseload and is labelled (REQ-ECO-07 AC2, REQ-ECO-08 AC2)', () => {
    expect(em.avoided.method_label).toBe('Estimated avoided (eGRID non-baseload)');
    expect(em.avoided.available).toBe(true);
    expect(em.avoided.factor_lb_per_mwh).toBe(984.4);
    expect(em.avoided.avoided_kg_co2e).toBeCloseTo(450000 * 0.9844 * 0.45359237, 6);
  });
  it('net reduction = avoided − genset CO2 incl. test runs (REQ-ECO-07 AC3)', () => {
    expect(em.onsite_combustion_kg_co2).toBeCloseTo(1020, 9);
    expect(em.net_reduction_kg_co2e).toBeCloseTo(em.avoided.avoided_kg_co2e - 1020, 9);
    expect(em.net_reduction_kg_co2e).toBeLessThan(em.avoided.avoided_kg_co2e);
    expect(em.market_based_note_key).toBe('scope2_market_based_not_modelled');
  });
  it('no non-baseload factor → not available, never the average (REQ-ECO-07 AC5)', () => {
    const t = { source: 'S31', edition: 'eGRID2023', subregions: { XX: { total_output_co2e_lb_per_mwh: 500, nonbaseload_co2e_lb_per_mwh: null } } };
    const e = computeEmissions({ egrid: t, subregion: 'XX', import_kwh_before: 10, import_kwh_after: 5 });
    expect(e.avoided.available).toBe(false);
    expect(e.avoided.avoided_kg_co2e).toBeNull();
    expect(e.avoided.factor_lb_per_mwh).toBeNull();
    expect(e.net_reduction_kg_co2e).toBeNull();
    expect(emissionsWarnings(e).map((w) => w.code)).toContain('AVOIDED_EMISSIONS_NOT_AVAILABLE');
  });
  it('missing or unknown subregion throws (REQ-ECO-07 AC4)', () => {
    expect(() => computeEmissions({ egrid, subregion: '', import_kwh_before: 1, import_kwh_after: 1 })).toThrow();
    expect(() => computeEmissions({ egrid, subregion: 'ZZZZ', import_kwh_before: 1, import_kwh_after: 1 })).toThrow();
  });
});

describe('banned claims (REQ-ECO-08, docs/09 §9.3)', () => {
  it('no exported label contains a banned phrase', () => {
    for (const [k, v] of Object.entries(EMISSIONS_LABELS)) expect(scanBanned(v), k).toEqual([]);
    expect(assertLabelsClean()).toBe(true);
  });
  it('the guard rejects a banned label and an average-factor "avoided" label', () => {
    expect(() => assertLabelsClean({ ...EMISSIONS_LABELS, net_reduction: 'Carbon neutral operation' })).toThrow();
    expect(() => assertLabelsClean({ ...EMISSIONS_LABELS, avoided: 'Avoided (eGRID total output)' })).toThrow();
  });
  it('the computed result and warnings carry no banned phrase', () => {
    const em = computeEmissions({ egrid, subregion: 'CAMX', import_kwh_before: 100, import_kwh_after: 0, export_kwh: 0, genset_fuel_gal: 50 });
    expect(scanBanned(JSON.stringify(em))).toEqual([]);
    expect(scanBanned(JSON.stringify(emissionsWarnings(em)))).toEqual([]);
  });
});

describe('wave-4 regressions (emissions)', () => {
  it('REG Hana-D-01/Ruth-F-12: emissions.js imports under plain Node 22 and EGRID2023 is the JSON table (single source)', async () => {
    const { execFileSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const { dirname, resolve } = await import('node:path');
    const app = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', "const m = await import('./src/engine/emissions.js'); process.stdout.write(String(Object.keys(m.EGRID2023.subregions).length));"], { cwd: app, stdio: 'pipe' });
    expect(String(out)).toBe('27');
    const { EGRID2023 } = await import('./emissions.js');
    expect(EGRID2023).toEqual(egrid);
    const e1 = computeEmissions({ subregion: 'FRCC', import_kwh_before: 10, import_kwh_after: 5 });
    const e2 = computeEmissions({ egrid, subregion: 'FRCC', import_kwh_before: 10, import_kwh_after: 5 });
    expect(e1).toEqual(e2);
  });
  it('REG Ruth-F-5: net reduction is avoided − (onsite_after − onsite_before); before/after/delta reported', () => {
    const em = computeEmissions({ egrid, subregion: 'FRCC', import_kwh_before: 1e6, import_kwh_after: 6e5, export_kwh: 5e4, genset_fuel_gal: 100, genset_fuel_gal_before: 40 });
    expect(em.onsite_before_kg_co2).toBeCloseTo(408, 9);
    expect(em.onsite_after_kg_co2).toBeCloseTo(1020, 9);
    expect(em.onsite_delta_kg_co2).toBeCloseTo(612, 9);
    expect(em.onsite_combustion_kg_co2).toBe(em.onsite_after_kg_co2); // compatibility
    expect(em.net_reduction_kg_co2e).toBeCloseTo(em.avoided.avoided_kg_co2e - 612, 9);
  });
  it('REG Ruth-F-5: a do-nothing design (same imports, same genset fuel) has net 0 and no NET_EMISSIONS_INCREASE', () => {
    const em = computeEmissions({ egrid, subregion: 'RFCW', import_kwh_before: 5e5, import_kwh_after: 5e5, export_kwh: 0, genset_fuel_gal: 300, genset_fuel_gal_before: 300 });
    expect(em.onsite_delta_kg_co2).toBe(0);
    expect(em.net_reduction_kg_co2e).toBe(0);
    expect(emissionsWarnings(em).map((w) => w.code)).not.toContain('NET_EMISSIONS_INCREASE');
  });
  it('REG Ruth-F-5: less genset fuel than baseline adds to the reduction; more fuel than avoided still warns', () => {
    const less = computeEmissions({ egrid, subregion: 'RFCW', import_kwh_before: 100, import_kwh_after: 100, genset_fuel_gal: 10, genset_fuel_gal_before: 30 });
    expect(less.net_reduction_kg_co2e).toBeCloseTo(204, 9);
    const more = computeEmissions({ egrid, subregion: 'RFCW', import_kwh_before: 100, import_kwh_after: 100, genset_fuel_gal: 30, genset_fuel_gal_before: 10 });
    expect(emissionsWarnings(more).map((w) => w.code)).toContain('NET_EMISSIONS_INCREASE');
    expect(() => computeEmissions({ egrid, subregion: 'RFCW', import_kwh_before: 1, import_kwh_after: 1, genset_fuel_gal_before: -1 })).toThrow();
  });
});
