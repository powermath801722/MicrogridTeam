import { describe, it, expect } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { SAMPLE_SITES, loadSampleSite, TAMPA_REAL_LABEL, TAMPA_REAL_PROVENANCE } from './index.js';
import { generateSchool, generateWaterPlant, mulberry32 } from './generate.js';
import { decodeTenths, BAYVIEW_SITE_TENTHS } from './bayview-clinic.js';
import { decodeHundredths } from './tampa-outpatient-real.js';
import { validateAll } from '../../engine/schema.js';
import { EngineError } from '../../engine/errors.js';

const here = dirname(fileURLToPath(import.meta.url));
const sum = (a) => a.reduce((p, q) => p + q, 0);
const IDS = ['bayview-clinic', 'harbor-school', 'riverside-water'];
const pvIds = (() => {
  const src = readFileSync(resolve(here, '../pv/sites.js'), 'utf8');
  return [...src.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]);
})();
const egrid = JSON.parse(readFileSync(resolve(here, '../egrid2023.json'), 'utf8'));

describe('catalogue', () => {
  it('3 synthetic sites in fixed order, then the real-data site appended (Study defaults to index 0)', () => {
    expect(SAMPLE_SITES.map((s) => s.id)).toEqual([...IDS, 'tampa-outpatient-real']);
    expect(SAMPLE_SITES.every((s) => s.synthetic === true && s.label && s.description && s.building_type)).toBe(true);
    expect(SAMPLE_SITES.map((s) => s.building_type)).toEqual(['clinic', 'school', 'water_treatment', 'clinic']);
  });
  it('unknown id throws EngineError UNKNOWN_SAMPLE', () => {
    expect(() => loadSampleSite('nope')).toThrow(EngineError);
    try { loadSampleSite('__proto__'); } catch (e) { expect(e.code).toBe('UNKNOWN_SAMPLE'); }
    expect(() => loadSampleSite(undefined)).toThrow(/Unknown sample/);
  });
});

describe.each(IDS)('%s', (id) => {
  const { site, design, assumptions } = loadSampleSite(id);
  it('is complete and valid', () => {
    expect(validateAll(site, design, assumptions)).toEqual({ ok: true, errors: [] });
  });
  it('is labelled synthetic with a load tier and provenance (REQ-DAT-03)', () => {
    expect(site.synthetic).toBe(true);
    expect(site.name).toMatch(/ \(synthetic sample\)$/);
    expect(site.load.tier).toBe('synthetic');
    expect(site.load.year).toBe(2025);
    expect(site.load.source_label).toMatch(/synthetic/);
    expect(site.tariff.illustrative).toBe(true);
    expect(site.tariff.schema_version).toBe('tariff/1');
    expect(site.tariff.escalation_pct_yr).toBe(2.5);
  });
  it('has 8,760 non-negative plain-number hours and critical <= site load', () => {
    expect(Array.isArray(site.load.hourly_kw)).toBe(true);
    expect(site.load.hourly_kw).toHaveLength(8760);
    expect(site.critical.mode).toBe('series');
    expect(site.critical.hourly_kw).toHaveLength(8760);
    let minSite = Infinity;
    for (let h = 0; h < 8760; h += 1) {
      expect(Number.isFinite(site.load.hourly_kw[h])).toBe(true);
      if (site.critical.hourly_kw[h] > site.load.hourly_kw[h]) throw new Error('critical exceeds load at ' + h);
      minSite = Math.min(minSite, site.load.hourly_kw[h]);
    }
    expect(minSite).toBeGreaterThan(0);
  });
  it('points at a bundled PV profile and an eGRID subregion that exist', () => {
    expect(pvIds).toContain(site.pv.profile_id);
    expect(Object.keys(egrid.subregions)).toContain(site.location.egrid_subregion);
    expect(site.pv.live_requested).toBe(false);
  });
  it('has a tax-exempt-owner assumption and ITC dates but no FEOC attestation', () => {
    expect(assumptions.tax_rate.value).toBe(0);
    expect(assumptions.itc.feoc_attested).toBe(false);
    expect(assumptions.itc.begin_construction).toBe('2027-04-01');
  });
  it('returns independent copies', () => {
    const a = loadSampleSite(id);
    a.site.load.hourly_kw[0] = -999;
    a.site.tariff.energy_periods.pop();
    expect(loadSampleSite(id).site.load.hourly_kw[0]).not.toBe(-999);
    expect(loadSampleSite(id).site.tariff.energy_periods).toHaveLength(3);
  });
  it('is deterministic', () => {
    expect(JSON.stringify(loadSampleSite(id))).toBe(JSON.stringify(loadSampleSite(id)));
  });
});

describe('Bayview matches docs/artifacts (REQ-DAT-03 AC2)', () => {
  const { site, design } = loadSampleSite('bayview-clinic');
  const kwh = sum(site.load.hourly_kw);
  it('annual load about 1.26 GWh, peak about 291 kW, critical average about 66 kW (within 2 %)', () => {
    expect(Math.abs(kwh / 1.26e6 - 1)).toBeLessThan(0.02);
    expect(Math.abs(Math.max(...site.load.hourly_kw) / 291 - 1)).toBeLessThan(0.02);
    expect(Math.abs(sum(site.critical.hourly_kw) / 8760 / 66 - 1)).toBeLessThan(0.02);
  });
  it('is the CSV, value for value', () => {
    const lines = readFileSync(resolve(here, '../../../../docs/artifacts/sample-site-load-8760.csv'), 'utf8').trim().split('\n').slice(1);
    expect(lines).toHaveLength(8760);
    for (const i of [0, 1, 4320, 8759]) {
      const [, s, c] = lines[i].split(',');
      expect(site.load.hourly_kw[i]).toBe(Number(s));
      expect(site.critical.hourly_kw[i]).toBe(Number(c));
    }
    expect(site.load.hourly_kw).toEqual(lines.map((l) => Number(l.split(',')[1])));
  });
  it('site notes: location, genset, goal, roof, tariff', () => {
    expect(site.location).toEqual({ lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, egrid_subregion: 'FRCC' });
    expect(site.existing_genset).toEqual({ rated_kw: 150, tank_gal: 500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2009 });
    expect(site.resilience_goal).toEqual({ duration_h: 72, min_fraction_survived: 0.9 });
    expect(site.roof_area_m2).toBe(2600);
    expect(site.carport_spaces).toBe(60);
    expect(site.tariff.energy_periods.map((p) => p.id)).toEqual(['on_peak', 'on_peak_winter', 'off_peak']);
    expect(design.genset.source).toBe('existing');
    expect(design.bess.kwh_usable).toBeLessThanOrEqual(design.bess.kwh_nameplate);
  });
  it('bundle stays compact', () => {
    expect(statSync(resolve(here, 'bayview-clinic.js')).size).toBeLessThan(100 * 1024);
    expect(decodeTenths('851 789')).toEqual([85.1, 78.9]);
    expect(BAYVIEW_SITE_TENTHS.split(' ')).toHaveLength(8760);
  });
});

describe('generated sites: seeds and load shape', () => {
  it('mulberry32 is reproducible and seed-sensitive', () => {
    const a = mulberry32(101); const b = mulberry32(101); const c = mulberry32(202);
    const xs = [a(), a(), a()];
    expect(xs).toEqual([b(), b(), b()]);
    expect(xs[0]).not.toBe(c());
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('school (seed 101): regression totals, weekday daytime peak, summer dip, weekends low', () => {
    const g = generateSchool();
    expect(g.site_kw).toHaveLength(8760);
    expect(sum(g.site_kw)).toBeCloseTo(798450.1, 0);
    expect(Math.max(...g.site_kw)).toBe(273.9);
    const at = (doy, hr) => g.site_kw[doy * 24 + hr];
    // Wed Jan 1 2025 is doy 0; Wed Jan 8 = doy 7, 10:00 vs Sat Jan 11 = doy 10, 10:00
    expect(at(7, 10)).toBeGreaterThan(at(10, 10) * 2);
    expect(at(7, 10)).toBeGreaterThan(at(7, 2) * 2);
    const monthMean = (m0, m1) => sum(g.site_kw.slice(m0 * 24, m1 * 24)) / ((m1 - m0) * 24);
    expect(monthMean(181, 212)).toBeLessThan(monthMean(244, 273)); // July (summer break) < September
    expect(monthMean(181, 212)).toBeLessThan(monthMean(120, 151) * 0.8); // July well below May
  });
  it('water plant (seed 202): regression totals, flat 24/7 base, pumping peaks', () => {
    const g = generateWaterPlant();
    expect(sum(g.site_kw)).toBeCloseTo(2113628.9, 0);
    expect(Math.max(...g.site_kw)).toBe(403);
    expect(Math.min(...g.site_kw)).toBeGreaterThan(0.4 * Math.max(...g.site_kw)); // load factor: base is flat
    const mean = sum(g.site_kw) / 8760;
    expect(mean / Math.max(...g.site_kw)).toBeGreaterThan(0.5);
    expect(g.critical_kw.every((c, i) => c <= g.site_kw[i])).toBe(true);
  });
  it('the two shapes differ', () => {
    const a = generateSchool(); const b = generateWaterPlant();
    expect(a.site_kw[10]).not.toBe(b.site_kw[10]);
  });
  it('generate.js uses no forbidden non-determinism', () => {
    const src = readFileSync(resolve(here, 'generate.js'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/Math\.random|Date\.now|new Date|Math\.(sin|cos|exp|log|pow)|performance\.now|Intl/);
  });
});

describe('tampa-outpatient-real: NREL ComStock 2018 + Tampa Electric GSD Jan 2026 [S57][S58]', () => {
  const { site, design, assumptions } = loadSampleSite('tampa-outpatient-real');
  const realDir = resolve(here, '../../../../docs/artifacts/real');
  const rows = readFileSync(resolve(realDir, 'hillsborough-outpatient-2018-8760.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
  const csvSite = rows.map((r) => Number(r[1]));
  const csvCrit = rows.map((r) => Number(r[2]));
  const json = JSON.parse(readFileSync(resolve(realDir, 'teco-gsd-jan2026-tariff.json'), 'utf8'));
  it('validates and has the agreed label, id and location', () => {
    expect(validateAll(site, design, assumptions)).toEqual({ ok: true, errors: [] });
    expect(site.id).toBe('tampa-outpatient-real');
    expect(site.name).toBe(TAMPA_REAL_LABEL);
    expect(SAMPLE_SITES.find((s) => s.id === site.id).label).toBe('Tampa outpatient clinic: real public data (NREL ComStock 2018 + Tampa Electric GSD 2026)');
    expect(site.location).toEqual({ lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, egrid_subregion: 'FRCC' });
    expect(site.pv.profile_id).toBe('fl-tampa-tmy');
    expect(pvIds).toContain(site.pv.profile_id);
  });
  it('annual kWh and peak match the CSV within 0.5 % (and the README: 795,853 kWh, 227.4 kW)', () => {
    const kwh = sum(site.load.hourly_kw);
    expect(Math.abs(kwh / sum(csvSite) - 1)).toBeLessThan(0.005);
    expect(Math.abs(Math.max(...site.load.hourly_kw) / Math.max(...csvSite) - 1)).toBeLessThan(0.005);
    expect(Math.abs(kwh / 795853 - 1)).toBeLessThan(0.005);
    expect(Math.abs(Math.max(...site.load.hourly_kw) / 227.4 - 1)).toBeLessThan(0.005);
    expect(Math.abs(sum(site.critical.hourly_kw) / 8760 / 39.2 - 1)).toBeLessThan(0.01);
  });
  it('is the CSV value for value, critical <= site', () => {
    expect(site.load.hourly_kw).toEqual(csvSite);
    expect(site.critical.hourly_kw).toEqual(csvCrit);
    expect(rows[0][0]).toBe('2018-01-01 00:00');
    expect(rows[8759][0]).toBe('2018-12-31 23:00');
    expect(site.load.year).toBe(2018);
  });
  it('tariff fields equal the JSON (real rates, not illustrative)', () => {
    const t = site.tariff;
    expect(t.name).toBe(json.name);
    expect(t.illustrative).toBe(false);
    expect(t.currency).toBe(json.currency);
    expect(t.fixed_monthly).toBe(json.fixed_monthly);
    expect(t.energy_periods).toEqual(json.energy_periods);
    expect(t.demand).toEqual(json.demand);
    expect(t.export).toEqual({ mode: json.export.mode, rate_kwh: json.export.rate_kwh });
    expect(t.escalation_pct_yr).toBe(json.escalation_pct_yr);
    expect(t.time_basis).toBe(json.time_basis);
    // the summed component breakdown in the JSON agrees with the rates used (cents/kWh -> USD, USD/kW)
    const c = json.components;
    const e = Object.entries(c.energy_cents_per_kwh).filter(([k]) => k !== c.modelled_energy_rate_excludes).reduce((a, [, b]) => a + b, 0) / 100;
    expect(c.modelled_energy_rate_excludes).toBe('storm_surcharge_until_2026_08');
    const d = Object.values(c.demand_usd_per_kw).reduce((a, b) => a + b, 0);
    expect(Math.abs(e - t.energy_periods[0].rate_kwh)).toBeLessThan(1e-9);
    expect(Math.abs(d - t.demand.facility_rate_kw)).toBeLessThan(1e-9);
    expect(Math.abs(c.basic_service_charge_usd_per_day * 365 / 12 - t.fixed_monthly)).toBeLessThan(0.01);
  });
  it('honest tier and provenance: modelled data is tier synthetic; cites S57/S58; critical split user/V', () => {
    expect(site.load.tier).toBe('synthetic');
    expect(site.synthetic).toBe(true);
    expect(site.load.source_label.length).toBeLessThanOrEqual(200);
    expect(site.load.source_label).toMatch(/S57/);
    expect(site.load.source_label).toMatch(/S58/);
    expect(site.load.source_label).toMatch(/not metered/);
    expect(site.load.source_label).toMatch(/critical split user\/V/);
    expect(TAMPA_REAL_PROVENANCE.load).toMatch(/S57/);
    expect(TAMPA_REAL_PROVENANCE.tariff).toMatch(/S58/);
    expect(TAMPA_REAL_PROVENANCE.critical).toMatch(/user.*V/);
  });
  it('same design defaults as Bayview, so the two are comparable', () => {
    const b = loadSampleSite('bayview-clinic');
    expect(design).toEqual(b.design);
    expect(assumptions).toEqual(b.assumptions);
    expect(site.existing_genset).toEqual(b.site.existing_genset);
    expect(site.resilience_goal).toEqual({ duration_h: 72, min_fraction_survived: 0.9 });
    expect(assumptions.tax_status).toBe('tax_exempt');
    expect(assumptions.itc.begin_construction).toBe('2027-04-01');
    expect(assumptions.itc.placed_in_service).toBe('2027-12-15');
    expect(design.pv.kwdc).toBe(400);
    expect(design.bess.kw).toBe(250);
    expect(design.bess.kwh_usable).toBe(1000);
  });
  it('bundle stays reasonable and the other samples are untouched', () => {
    expect(statSync(resolve(here, 'tampa-outpatient-real.js')).size).toBeLessThan(120 * 1024);
    expect(decodeHundredths('4234 1736')).toEqual([42.34, 17.36]);
    expect(sum(loadSampleSite('bayview-clinic').site.load.hourly_kw)).toBeCloseTo(sum(decodeTenths(BAYVIEW_SITE_TENTHS)), 6);
  });
});
