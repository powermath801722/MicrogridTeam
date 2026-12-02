import { describe, it, expect } from 'vitest';
import { DEFAULTS, DEFAULT_LIST, DEFAULT_LABELS, makeDefaultDesign, makeDefaultAssumptions, mergeAssumptions } from './defaults.js';
import { isQuantity, collectQuantities, UNITS, validateDesign, validateAssumptions, q, QUANTITY_FIELDS } from '../engine/schema.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const sources = readFileSync(resolve(here, '../../../docs/sources.md'), 'utf8');
const knownIds = new Set([...sources.matchAll(/^\| (S\d\d) \|/gm)].map((m) => m[1]));

describe('DEFAULTS catalogue (REQ-ENG-15 AC1)', () => {
  const all = collectQuantities(DEFAULTS);
  it('is deeply frozen', () => {
    expect(Object.isFrozen(DEFAULTS)).toBe(true);
    expect(Object.isFrozen(DEFAULTS.design.pv.dc_ac_ratio)).toBe(true);
    expect(() => { 'use strict'; DEFAULTS.design.pv.dc_ac_ratio.value = 9; }).toThrow();
  });
  it('every default is a Quantity {value, unit, source} with a known unit and a legal source', () => {
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const e of all) {
      expect(typeof e.value, e.key).toBe('number');
      expect(UNITS, e.key).toContain(e.unit);
      expect(e.source, e.key).toMatch(/^(S\d\d|user|quote)$/);
    }
  });
  it('every S## cited exists in docs/sources.md', () => {
    expect(knownIds.size).toBeGreaterThanOrEqual(56); // S57-S59 added with the real Tampa data; never shrinks
    for (const id of ['S57', 'S58', 'S59']) expect(knownIds.has(id), id).toBe(true);
    for (const e of all) if (e.source.startsWith('S')) expect(knownIds.has(e.source), `${e.key} cites ${e.source}`).toBe(true);
  });
  it('every default has a note, a label and (for S##) a status', () => {
    for (const e of DEFAULT_LIST) {
      expect(e.note.length, e.key).toBeGreaterThan(10);
      expect(DEFAULT_LABELS[e.key]).toBe(e.label);
      if (e.source.startsWith('S')) expect(['H', 'M', 'V']).toContain(e.status);
      else expect(e.status).toBeNull();
    }
  });
  it('units agree with the schema field table, so provenance cannot drift', () => {
    for (const e of DEFAULT_LIST) expect(QUANTITY_FIELDS[e.key]?.unit, e.key).toBe(e.unit);
    for (const [k, spec] of Object.entries(QUANTITY_FIELDS)) if (!spec.null) expect(DEFAULT_LIST.some((e) => e.key === k), k).toBe(true);
  });
  it('contract values from ADR 0002 / REQ-ECO-01', () => {
    const v = (k) => DEFAULT_LIST.find((e) => e.key === k).value;
    expect(v('design.bess.rte_ac')).toBe(0.88);
    expect(v('design.genset.f0_gal_per_h_per_kw')).toBe(0.0066);
    expect(v('design.genset.f1_gal_per_kwh')).toBe(0.068);
    expect(v('design.genset.min_load_ratio')).toBe(0.3);
    expect(v('assumptions.horizon_years')).toBe(25);
    expect(v('assumptions.discount_rate')).toBe(0.07);
    expect(v('assumptions.capex.pv_roof_usd_per_wdc')).toBe(1.8);
    expect(v('assumptions.capex.bess_usd_per_kwh')).toBe(550);
    expect(v('assumptions.capex.genset_usd_per_kw')).toBe(700);
    expect(v('assumptions.capex.controls_min_usd')).toBe(150000);
    expect(v('assumptions.om.pv_usd_per_kwdc_yr')).toBe(18);
    expect(v('assumptions.replacements.inverter_year')).toBe(13);
    expect(v('assumptions.replacements.inverter_usd_per_wac')).toBe(0.1);
    expect(v('assumptions.degradation.pv_per_yr')).toBe(0.005);
    expect(v('assumptions.emissions.diesel_kg_co2_per_gal')).toBe(10.2);
    expect(v('assumptions.pv_density_kwdc_per_m2')).toBe(0.18);
  });
  it('the BESS default is an installed price, not a pack price (REQ-NEG-10)', () => {
    expect(DEFAULTS.assumptions.capex.bess_usd_per_kwh.value).toBeGreaterThan(200);
  });
  it('values the docs mark as placeholders say so', () => {
    for (const k of ['assumptions.resilience_value.usd_per_kwh_unserved', 'assumptions.fuel.natural_gas_usd_per_gal_equiv']) {
      expect(DEFAULT_LIST.find((e) => e.key === k).note).toMatch(/PLACEHOLDER/);
    }
  });
});

describe('factories', () => {
  it('make valid, independent deep copies', () => {
    const a = makeDefaultAssumptions();
    const b = makeDefaultAssumptions();
    expect(validateAssumptions(a)).toEqual({ ok: true });
    a.discount_rate.value = 0.5;
    expect(b.discount_rate.value).toBe(0.07);
    expect(DEFAULTS.assumptions.discount_rate.value).toBe(0.07);
    const d = makeDefaultDesign();
    expect(validateDesign(d)).toEqual({ ok: true });
    expect(d.pv.kwdc).toBe(0);
    expect(d.genset.source).toBe('none');
    expect(d.bess.resilience_soc_floor).toBeNull();
    expect(Object.isFrozen(d)).toBe(false);
  });
  it('default assumptions: ITC dates null, FEOC unchecked, degradation on, resilience value off', () => {
    const a = makeDefaultAssumptions();
    expect(a.itc).toEqual({ begin_construction: null, placed_in_service: null, pwa: false, domestic_content: false, feoc_attested: false });
    expect(a.degradation.enabled).toBe(true);
    expect(a.resilience_value.enabled).toBe(false);
    expect(a.macrs.bonus_enabled).toBe(false);
  });
  it('every Quantity in the factories is a Quantity', () => {
    for (const e of collectQuantities(makeDefaultAssumptions(), 'assumptions')) expect(e.key.startsWith('assumptions.')).toBe(true);
    expect(isQuantity(makeDefaultDesign().pv.dc_ac_ratio)).toBe(true);
  });
});

describe('mergeAssumptions', () => {
  it('a quote replaces the whole Quantity, including source and note', () => {
    const base = makeDefaultAssumptions();
    const m = mergeAssumptions(base, { capex: { bess_usd_per_kwh: q(480, 'USD/kWh', 'quote') } });
    expect(m.capex.bess_usd_per_kwh).toEqual({ value: 480, unit: 'USD/kWh', source: 'quote' });
    expect(m.capex.pv_roof_usd_per_wdc).toEqual(base.capex.pv_roof_usd_per_wdc);
    expect(base.capex.bess_usd_per_kwh.value).toBe(550); // not mutated
    expect(validateAssumptions(m)).toEqual({ ok: true });
  });
  it('merges plain flags and nested objects, replaces arrays and nulls', () => {
    const m = mergeAssumptions(makeDefaultAssumptions(), { itc: { begin_construction: '2027-04-01', pwa: true }, degradation: { enabled: false } });
    expect(m.itc).toEqual({ begin_construction: '2027-04-01', placed_in_service: null, pwa: true, domestic_content: false, feoc_attested: false });
    expect(m.degradation.enabled).toBe(false);
    expect(m.degradation.pv_per_yr.value).toBe(0.005);
    expect(mergeAssumptions({ a: [1, 2] }, { a: [3] })).toEqual({ a: [3] });
  });
  it('no overrides returns an equal deep copy', () => {
    const base = makeDefaultAssumptions();
    const m = mergeAssumptions(base, undefined);
    expect(m).toEqual(base);
    expect(m).not.toBe(base);
    expect(m.horizon_years).not.toBe(base.horizon_years);
  });
});
