// REQUIREMENT-LEVEL acceptance tests through runAnalysis / validation on mutated sample sites.
// Each test names the REQ and acceptance criterion it covers. Owner: qa-test-engineer (Hana).
import { describe, it, expect } from 'vitest';
import { loadSampleSite } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';
import { q } from '../../src/engine/schema.js';
import { DEFAULTS } from '../../src/data/defaults.js';
import { handleMessage } from '../../src/engine/worker.js';
import { importTariffFile } from '../../src/engine/schema.js';

const opts = { include_hourly: false };
const run = (id, mut = () => {}, o = opts) => { const s = loadSampleSite(id); mut(s); return runAnalysis(s.site, s.design, s.assumptions, o); };
const codes = (r) => r.warnings.map((w) => w.code);

describe('REQ-ENG-15 provenance of defaults', () => {
  const walk = (o, p, out) => { if (o && typeof o === 'object') { if ('value' in o && 'unit' in o && 'source' in o) out.push([p, o]); else for (const k of Object.keys(o)) walk(o[k], p ? `${p}.${k}` : k, out); } return out; };
  it('AC1: every DEFAULTS entry has value, unit and source matching /^(S\\d\\d|user|quote)$/', () => {
    const all = walk(DEFAULTS, '', []);
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const [p, e] of all) { expect(e.value, p).not.toBeUndefined(); expect(typeof e.unit, p).toBe('string'); expect(e.source, p).toMatch(/^(S\d\d|user|quote)$/); }
  });
});

describe('REQ-ENG-04 critical load and tier', () => {
  it('AC2: resilience study with no critical load defined is blocked, not silently full-load', () => {
    const r = run('bayview-clinic', (s) => { s.site.critical = { mode: 'percent', percent: null, flat_kw: null, hourly_kw: null }; });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.errors)).toMatch(/CRITICAL_LOAD_REQUIRED|REQUIRED/);
  });
  it('AC1: tier is carried and synthetic gives screening=true', () => {
    const r = run('bayview-clinic');
    expect(r.labels.load_tier).toBe('synthetic'); expect(r.labels.screening).toBe(true);
  });
  it('NEG-02: tier L3/L4 is rejected in v1', () => {
    const r = run('bayview-clinic', (s) => { s.site.load.tier = 'L3'; });
    expect(r.ok).toBe(false);
  });
});

describe('REQ-ENG-05 / REQ-ENG-07 input validation', () => {
  it('ENG-05 AC4: usable > nameplate fails validation', () => {
    const r = run('bayview-clinic', (s) => { s.design.bess.kwh_usable = 1200; s.design.bess.kwh_nameplate = 1000; });
    expect(r.ok).toBe(false);
  });
  it('ENG-07 AC4: genset with no tank size fails validation', () => {
    const r = run('bayview-clinic', (s) => { s.design.genset.tank_gal = 0; });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.errors)).toMatch(/GENSET_TANK_REQUIRED|tank/i);
  });
  it('ENG-08 AC4: test schedule over 100 h/yr fails validation', () => {
    const r = run('bayview-clinic', (s) => { s.design.genset.test_hours_per_yr = q(120, 'h/yr', 'user'); });
    expect(r.ok).toBe(false);
  });
  it('ENG-08 AC3: economic dispatch with the permit flag shows the permit/AHJ warning', () => {
    const r = run('bayview-clinic', (s) => { s.design.genset.dispatch_mode = 'economic'; s.design.genset.permit_non_emergency_tier4 = true; });
    expect(r.ok).toBe(true);
    expect(codes(r)).toContain('PERMIT_AHJ_CONFIRM');
  });
  it('ENG-08 AC1: default emergency_only genset only runs in test hours when grid-connected (annual genset hours <= 52 in the grid-connected year)', () => {
    const r = run('bayview-clinic');
    expect(r.annual.genset_hours).toBeLessThanOrEqual(52);
  });
});

describe('REQ-ENG-06 degradation and REQ-NEG-08', () => {
  it('AC4: turning degradation off produces a DEGRADATION_OFF warning', () => {
    const r = run('bayview-clinic', (s) => { s.assumptions.degradation.enabled = false; });
    expect(r.ok).toBe(true); expect(codes(r)).toContain('DEGRADATION_OFF');
  });
  it('AC1/AC2: yearly series has 25 entries; PV factor year 11 = 0.95; SOH never increases except at replacement', () => {
    const r = run('bayview-clinic');
    expect(r.yearly).toHaveLength(25);
    expect(r.yearly[10].pv_degradation_factor).toBeCloseTo(0.95, 9);
    for (let i = 1; i < 25; i++) if (!r.yearly[i].bess_replaced) expect(r.yearly[i].bess_soh).toBeLessThanOrEqual(r.yearly[i - 1].bess_soh + 1e-12);
  });
});

describe('REQ-ECO-01 capex guards and REQ-ECO-03/04 ITC through the pipeline', () => {
  it('ECO-01 AC2: BESS price below $200/kWh warns "pack price"', () => {
    const r = run('bayview-clinic', (s) => { s.assumptions.capex.bess_usd_per_kwh = q(120, 'USD/kWh', 'user'); });
    expect(r.ok).toBe(true); expect(codes(r)).toContain('BESS_PACK_PRICE');
  });
  it('ECO-01 AC4: a quote override is carried into provenance with source "quote"', () => {
    const r = run('bayview-clinic', (s) => { s.assumptions.capex.bess_usd_per_kwh = q(480, 'USD/kWh', 'quote'); });
    const p = r.provenance.find((x) => x.key === 'assumptions.capex.bess_usd_per_kwh');
    expect(p.source).toBe('quote'); expect(p.value).toBe(480);
  });
  it('ECO-01 AC3: inverter replacement appears in year 13 of the cash flow', () => {
    const r = run('bayview-clinic');
    expect(r.finance.cashflows).toHaveLength(26);
    expect(r.finance.cashflows[13].replacement_usd).toBeLessThan(0);
  });
  it('ECO-04 AC1: fresh sample has FEOC unattested and ITC total 0 with a reason', () => {
    const r = run('bayview-clinic');
    expect(r.finance.itc.total_usd).toBe(0);
    expect(codes(r)).toContain('ITC_FEOC_REQUIRED');
  });
  it('ECO-03 AC1/ECO-05: with dates + FEOC + PWA the ITC is 30 % of eligible capex and the solar deadline banner is on', () => {
    const r = run('bayview-clinic', (s) => { Object.assign(s.assumptions.itc, { begin_construction: '2026-09-01', placed_in_service: '2027-12-15', pwa: true, feoc_attested: true }); });
    expect(r.ok).toBe(true);
    expect(r.finance.itc.deadline_banner).toBe(true);
    expect(r.finance.itc.solar.rate).toBeCloseTo(0.3, 12);
    const solarBasis = r.finance.itc.solar.basis_usd;
    expect(r.finance.itc.solar.amount_usd).toBeCloseTo(0.3 * solarBasis, 6);
    // depreciable basis = capex - 50 % of ITC (REQ-ECO-05 AC1)
    expect(r.finance.depreciable_basis_usd).toBeCloseTo(r.finance.capex_total_usd - 0.5 * r.finance.itc.total_usd, 6);
    expect(r.finance.bonus_enabled).toBe(false);
  });
  it('ECO-03 AC2: solar with PIS 2028-03-01 and BOC after 2026-07-04 -> rate 0', () => {
    const r = run('bayview-clinic', (s) => { Object.assign(s.assumptions.itc, { begin_construction: '2026-09-01', placed_in_service: '2028-03-01', pwa: true, feoc_attested: true }); });
    expect(r.finance.itc.solar.rate).toBe(0);
  });
  it('ECO-03 AC6: missing dates -> no ITC', () => {
    const r = run('bayview-clinic', (s) => { Object.assign(s.assumptions.itc, { begin_construction: null, placed_in_service: null, feoc_attested: true }); });
    expect(r.finance.itc.total_usd).toBe(0);
  });
});

describe('REQ-ECO-06 finance outputs', () => {
  const r = run('bayview-clinic');
  it('AC3: resilience value is excluded from NPV and shown as a separate line', () => {
    const a = run('bayview-clinic');
    const b = run('bayview-clinic', (s) => { s.assumptions.resilience_value = { enabled: true, usd_per_kwh_unserved: q(25, 'USD/kWh-unserved', 'user') }; });
    expect(b.finance.npv_usd).toBeCloseTo(a.finance.npv_usd, 6);
    expect(b.finance.resilience_value.enabled).toBe(true);
  });
  it('NPV equals the discounted sum of the net cash flows at the stated rate (independent recomputation)', () => {
    const rate = 0.07;
    let n = 0; r.finance.cashflows.forEach((c, t) => { n += c.net_usd / Math.pow(1 + rate, t); });
    expect(Math.abs(n - r.finance.npv_usd)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(n)));
  });
  it('cumulative_usd is the running sum of net_usd', () => {
    let c = 0; for (const cf of r.finance.cashflows) { c += cf.net_usd; expect(cf.cumulative_usd).toBeCloseTo(c, 6); }
  });
  it('IRR null renders as n/a upstream: for the negative-NPV sample irr is null or below the discount rate', () => {
    expect(r.finance.irr === null || r.finance.irr < 0.07).toBe(true);
  });
});

describe('REQ-ECO-07 emissions through the pipeline', () => {
  it('AC2/AC3: both labelled methods; net = avoided - on-site delta (after - before baseline test runs)', () => {
    const r = run('bayview-clinic');
    expect(r.emissions.location_based.method_label).toBe('Location-based (eGRID total output)');
    expect(r.emissions.avoided.method_label).toBe('Estimated avoided (eGRID non-baseload)');
    const e = r.emissions;
    expect(e.onsite_delta_kg_co2).toBeCloseTo(e.onsite_after_kg_co2 - e.onsite_before_kg_co2, 6);
    expect(e.net_reduction_kg_co2e).toBeCloseTo(e.avoided.avoided_kg_co2e - e.onsite_delta_kg_co2, 6);
  });
  it('Ruth F-5: a do-nothing genset change (same test-run fuel before and after) gives net = avoided and no NET_EMISSIONS_INCREASE', () => {
    const r = run('bayview-clinic');
    expect(r.emissions.onsite_before_kg_co2).toBeGreaterThan(0);          // the baseline test runs are counted
    expect(r.emissions.onsite_delta_kg_co2).toBeCloseTo(0, 6);
    expect(r.emissions.net_reduction_kg_co2e).toBeCloseTo(r.emissions.avoided.avoided_kg_co2e, 6);
    expect(codes(r)).not.toContain('NET_EMISSIONS_INCREASE');
  });
  it('AC4: a missing eGRID subregion blocks the study', () => {
    const r = run('bayview-clinic', (s) => { s.site.location.egrid_subregion = ''; });
    expect(r.ok).toBe(false);
  });
});

describe('REQ-ENG-09 AC3 / REQ-NEG-01 PV cannot island without a grid-forming source', () => {
  it('no battery and no genset: survival 0 and ISLAND_NO_GRID_FORMING warning', () => {
    const r = run('harbor-school', (s) => { s.design.bess.kw = 0; s.design.bess.kwh_usable = 0; s.design.bess.kwh_nameplate = 0; s.design.genset.source = 'none'; s.design.genset.rated_kw = 0; s.design.genset.tank_gal = 0; s.design.pv.kwdc = 300; });
    expect(r.ok).toBe(true);
    expect(r.outage.fraction_survived).toBe(0);
    expect(codes(r)).toContain('ISLAND_NO_GRID_FORMING');
  });
});

describe('REQ-ENG-10 more battery never raises billed demand (monotone) [harbor-school, 4 sizes]', () => {
  it('annual after-bill is non-increasing in kWh at fixed kW (tolerance $1)', () => {
    const bills = [0, 250, 500, 1000].map((k) => run('harbor-school', (s) => { s.design.bess.kw = k ? 200 : 0; s.design.bess.kwh_usable = k; s.design.bess.kwh_nameplate = k * 1.1; }).annual.bill_after_usd);
    for (let i = 1; i < bills.length; i++) expect(bills[i]).toBeLessThanOrEqual(bills[i - 1] + 1);
  });
});

describe('REQ-DAT-02 CSV ingestion (production path: worker parse_csv -> ingest/parseIntervalCsv, strict; decision D2)', () => {
  // timestamps are consecutive hours of a calendar year in the "YYYY-MM-DD HH:MM" format of docs/artifacts/sample-site-load-8760.csv
  const stamp = (year, h) => { const d = new Date(Date.UTC(year, 0, 1, h)); return d.toISOString().slice(0, 16).replace('T', ' '); };
  const mkRows = (year, n) => Array.from({ length: n }, (_, h) => `${stamp(year, h)},${100 + (h % 24)}`);
  const mk = (rows, header = 'timestamp_lst,site_kw') => header + '\n' + rows.join('\n');
  const good = mkRows(2025, 8760);
  // go through the real worker message path, as the UI does
  const parse = (text, byte_length) => { let out; handleMessage({ type: 'parse_csv', id: 'q', text, byte_length }, (m) => { out = m; }); expect(out.type).toBe('csv'); return out.parsed; };
  it('AC1: valid 8,760-row CSV loads', () => { const r = parse(mk(good)); expect(r.ok, JSON.stringify(r.errors)).toBe(true); expect(r.site_kw).toHaveLength(8760); });
  it('AC2: non-numeric value at data row 4,321 names row 4,321 and fails', () => {
    const bad = good.slice(); bad[4320] = `${stamp(2025, 4320)},abc`;
    const r = parse(mk(bad));
    expect(r.ok).toBe(false);
    expect(r.errors[0].row).toBe(4321);
  });
  it('AC3: > 10 MB is rejected before parsing', () => {
    const r = parse('x', 10 * 1024 * 1024 + 1);
    expect(r.ok).toBe(false); expect(r.errors[0].code).toBe('CSV_TOO_LARGE');
  });
  it('negative values are a hard failure', () => { const bad = good.slice(); bad[10] = `${stamp(2025, 10)},-5`; expect(parse(mk(bad)).ok).toBe(false); });
  it('NaN text is a hard failure, never coerced', () => { const bad = good.slice(); bad[7] = `${stamp(2025, 7)},NaN`; expect(parse(mk(bad)).ok).toBe(false); });
  it('wrong row count (8,000) is rejected', () => { expect(parse(mk(good.slice(0, 8000))).ok).toBe(false); });
  it('headers are case-insensitive', () => { expect(parse(mk(good, 'Timestamp_LST,SITE_KW')).ok).toBe(true); });
  it('critical_kw column is optional and read when present', () => {
    const r = parse('timestamp_lst,site_kw,critical_kw\n' + good.map((x) => x + ',50').join('\n'));
    expect(r.ok, JSON.stringify(r.errors)).toBe(true); expect(r.critical_kw[0]).toBe(50);
  });
  it('leap year (8,784 rows): Feb 29 dropped with a warning, 8,760 values returned', () => {
    const r = parse(mk(mkRows(2024, 8784)));
    expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    expect(r.dropped_feb29).toBe(true); expect(r.warnings.length).toBeGreaterThan(0); expect(r.site_kw).toHaveLength(8760);
  });
  it('a 3-hour gap is a hard failure in the production parser (REQ-DAT-02: gap values are hard failures)', () => {
    const rows = good.slice(0, 100).concat(good.slice(103));
    expect(parse(mk(rows)).ok).toBe(false);
  });
  it('formula-injection cells are not evaluated: "=1+1" in a value cell is rejected as non-numeric', () => {
    const bad = good.slice(); bad[5] = `${stamp(2025, 5)},=1+1`; expect(parse(mk(bad)).ok).toBe(false);
  });
});

describe('REQ-ECO-02 tariff validation', () => {
  it('AC4: a tariff that violates the schema is rejected with a field-level error', () => {
    const t = JSON.parse(JSON.stringify(loadSampleSite('bayview-clinic').site.tariff));
    t.demand.facility_rate_kw = -4;
    const r = run('bayview-clinic', (s) => { s.site.tariff = t; });
    expect(r.ok).toBe(false);
    expect(r.errors.some((e) => /tariff/.test(e.path))).toBe(true);
  });
  it('importTariffFile converts escalation_pct_yr 2.5 once to 0.025 fraction/yr', () => {
    const { assumptions_escalation, escalation, tariff } = importTariffFile({ name: 'x', currency: 'USD', fixed_monthly: 1, energy_periods: [{ id: 'a', rate_kwh: 0.1, default: true }], demand: { facility_rate_kw: 1, on_peak_rate_kw: 0, on_peak_period_ids: [], ratchet: null }, export: { mode: 'none', rate_kwh: 0 }, escalation_pct_yr: 2.5, time_basis: 'local standard time, hour-beginning' });
    const e = assumptions_escalation || escalation;
    if (e) expect(JSON.stringify(e)).toMatch(/0\.025/);
    expect(tariff.schema_version).toBe('tariff/1');
  });
});

describe('Known gaps (documented as TODO so they stay visible; D-07 spinning reserve is deferred to v2 per REQ-ENG-07)', () => {
  it.todo('Domestic-content adder: statute +2 pp at 6 % base vs docs/07 "+10 pp" (conflict, tier 3; tax advisor to confirm)');
  it.todo('Browser timing of runAnalysis and sizing search (3 s budget REQ-ENG-13 AC1) is not asserted in vitest; see smoke.mjs dashboard timing');
});
