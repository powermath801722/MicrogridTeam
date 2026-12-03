// Acceptance tests for the wave-4 fix-round requirements: REQ-ENG-16/17, REQ-ECO-09, REQ-DAT-05, REQ-PRO-06 (data side),
// REQ-ASK-06 (function side) and the Grace F-01 sizing rule. Owner: qa-test-engineer (Hana).
// NOTE: the engine's code for "user design removed the existing genset" is EXISTING_GENSET_REMOVED (requirements.md says
// GENSET_REMOVED; wording mismatch reported to the product manager). The UI parts (PRO-06, SEC-06) are in wave5-ui.test.jsx.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadSampleSite } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';
import { runSizing, buildCandidateGrid } from '../../src/engine/sizing.js';
import { handleMessage } from '../../src/engine/worker.js';
import { buildProposalCopy, warningItems, coverStampText } from '../../src/proposal/copy.js';
import { TAX_STATUS_NOTES } from '../../src/content/disclaimers.js';
import { DEFAULTS, OPTION_DEFAULTS } from '../../src/data/defaults.js';
import { handle, _resetLocalLimiter, quoteIsSubstantive, sanitizeAnswer, REFUSAL_TEXT } from '../../netlify/functions/ask.mjs';

const opts = { include_hourly: false };
const load = (id, mut = () => {}) => { const s = loadSampleSite(id); mut(s); return s; };
const run = (id, mut) => { const s = load(id, mut); return runAnalysis(s.site, s.design, s.assumptions, opts); };
const runWith = (id, mut) => { const s = load(id, mut); return { s, r: runAnalysis(s.site, s.design, s.assumptions, opts) }; };
const codes = (r) => r.warnings.map((w) => w.code);
const noGenset = (s) => { s.design.genset.source = 'none'; s.design.genset.rated_kw = 0; s.design.genset.tank_gal = 0; };

describe('Grace F-01 / REQ-ENG-16: sizing never drops an existing emergency genset (decision D1)', () => {
  const s = load('bayview-clinic');
  it('the Bayview site has an existing 150 kW genset (precondition)', () => { expect(s.site.existing_genset.rated_kw).toBe(150); });
  it('AC1: the candidate grid has 280 entries and every one keeps the existing genset (option "existing", never "none"/"new")', () => {
    const grid = buildCandidateGrid({ site: s.site, design: s.design, assumptions: s.assumptions });
    expect(grid).toHaveLength(280);   // 10 PV x (1 + 3 durations x 9 BESS steps) x 1 genset option
    for (const c of grid) {
      expect(c.genset_option).toBe('existing');
      expect(c.design.genset.source).toBe('existing');
      expect(c.design.genset.rated_kw).toBe(150);
      expect(c.design.genset.tank_gal).toBe(500);
    }
  });
  it('AC1: sizing results (top 5 and Pareto) all include the existing genset', () => {
    const z = runSizing(s.site, s.design, s.assumptions);
    expect(z.top.length).toBeGreaterThan(0); expect(z.pareto.length).toBeGreaterThan(0);
    for (const c of [...z.top, ...z.pareto]) { expect(c.design.genset.rated_kw).toBeGreaterThan(0); expect(c.design.genset.source).toBe('existing'); }
    expect(z.best_design.genset.rated_kw).toBeGreaterThan(0);
  });
  it('AC2: a user design that removes the genset runs, but carries EXISTING_GENSET_REMOVED (warn) naming the engineer of record and the AHJ', () => {
    expect(codes(run('bayview-clinic'))).not.toContain('EXISTING_GENSET_REMOVED');
    const r = run('bayview-clinic', noGenset);
    const w = r.warnings.find((x) => x.code === 'EXISTING_GENSET_REMOVED');
    expect(w, 'warning present').toBeTruthy(); expect(w.severity).toBe('warn');
    expect(w.message).toMatch(/engineer of record/); expect(w.message).toMatch(/authority having jurisdiction/);
  });
  it('AC2: replacing it with a new genset also warns', () => {
    const r = run('bayview-clinic', (x) => { x.design.genset.source = 'new'; });
    expect(codes(r)).toContain('EXISTING_GENSET_REMOVED');
  });
  it('AC2 (proposal side): the proposal copy carries the removal warning text next to the genset claim', () => {
    const s2 = load('bayview-clinic', noGenset); const r = runAnalysis(s2.site, s2.design, s2.assumptions, opts);
    const copy = buildProposalCopy(r, s2.assumptions);
    expect(JSON.stringify(copy)).toMatch(/engineer of record/);
    expect(warningItems(r).map((w) => w.code)).toContain('EXISTING_GENSET_REMOVED');
  });
  it('AC3: a site with no existing genset still offers "none" and "new" (no regression)', () => {
    const h = load('harbor-school');
    expect(h.site.existing_genset).toBeNull();
    const grid = buildCandidateGrid({ site: h.site, design: h.design, assumptions: h.assumptions });
    expect(grid).toHaveLength(560);
    expect([...new Set(grid.map((c) => c.genset_option))].sort()).toEqual(['new', 'none']);
  });
});

describe('REQ-ENG-17 / D4: N-1 survival disclosure', () => {
  it('AC1 [bayview]: the goal passes only with the genset; genset_dependent = true; N-1 fraction below the goal fraction', () => {
    const r = run('bayview-clinic');
    expect(r.outage.goal.pass).toBe(true);
    expect(r.outage.fraction_survived).toBe(1);
    expect(r.outage.genset_dependent).toBe(true);
    expect(r.outage.fraction_survived_without_genset).toBeLessThan(r.outage.goal.min_fraction_survived);
    expect(r.outage.fraction_survived_without_genset).toBeCloseTo(0.019635, 5); // v3 (V2-15, 10 % spinning reserve): was 12/365 = 0.03288
    expect(codes(r)).toContain('GENSET_SINGLE_POINT_OF_FAILURE');
  });
  it('AC2 (amended by v1-feedback #6): a design that passes without the genset is not genset-dependent, has no single-point-of-failure warning or wording, and still shows the N-1 figure because a generator exists', () => {
    const s = load('bayview-clinic', (x) => { x.site.resilience_goal.min_fraction_survived = 0.019; }); // v3 (V2-15): N-1 is 0.019635 with the 10 % spinning reserve (was 0.0329)
    const r = runAnalysis(s.site, s.design, s.assumptions, opts);
    expect(r.outage.fraction_survived_without_genset).toBeGreaterThanOrEqual(0.019);
    expect(r.outage.genset_dependent).toBe(false);
    expect(codes(r)).not.toContain('GENSET_SINGLE_POINT_OF_FAILURE');
    const copy = buildProposalCopy(r, s.assumptions);
    // v1-feedback #6 (owner decision) supersedes the v1 "absent" assertion: the N-1 claim is shown whenever a generator exists.
    expect(copy.sections.flatMap((x) => x.claims).map((c) => c.resultKey)).toContain('outage.fraction_survived_without_genset');
    expect(JSON.stringify(copy)).not.toMatch(/single point of failure/i);
  });
  it('AC3: the proposal claim cites outage.fraction_survived_without_genset and its number equals the Result field', () => {
    const s = load('bayview-clinic'); const r = runAnalysis(s.site, s.design, s.assumptions, opts);
    const copy = buildProposalCopy(r, s.assumptions);
    const claim = copy.sections.flatMap((x) => x.claims).find((c) => c.resultKey === 'outage.fraction_survived_without_genset');
    expect(claim, 'N-1 claim present').toBeTruthy();
    const pct = (r.outage.fraction_survived_without_genset * 100);
    expect(claim.text).toMatch(new RegExp(`${pct.toFixed(1).replace('.', '\\.')}|${Math.round(pct)}\\s?%`));
    expect(JSON.stringify(copy)).toMatch(/single point of failure/i);
  });
  it('AC4: with no genset in the design the N-1 figure is null (engine contract; requirements.md says "equals the main fraction": wording mismatch, reported) and the design is not genset-dependent', () => {
    const r = run('harbor-school', noGenset);
    expect(r.outage.fraction_survived_without_genset).toBeNull();
    expect(r.outage.genset_dependent).toBe(false);
  });
  it('Grace F-05: outage.grid_forming is carried (false for a PV-only island, true with BESS or genset)', () => {
    expect(run('bayview-clinic').outage.grid_forming).toBe(true);
    const pvOnly = run('harbor-school', (x) => { x.design.bess.kw = 0; x.design.bess.kwh_usable = 0; x.design.bess.kwh_nameplate = 0; noGenset(x); x.design.pv.kwdc = 300; });
    expect(pvOnly.outage.grid_forming).toBe(false);
  });
});

describe('REQ-ECO-09 owner tax status and elective pay (D3)', () => {
  const taxable = (x) => { x.assumptions.tax_status = 'taxable'; x.assumptions.tax_rate = { ...x.assumptions.tax_rate, value: 0.21 }; };
  const large = (x) => { x.site.roof_area_m2 = 20000; x.design.pv.kwdc = 1800; x.assumptions.itc = { ...x.assumptions.itc, feoc_attested: true }; }; // warning fires only when the ITC would otherwise be allowed // dc_ac 1.2 -> 1,500 kWac, above the 1 MWac line
  it('AC1: tax-exempt: tax_benefit_usd (MACRS shield) is 0 in every year', () => {
    const r = run('bayview-clinic');
    expect(r.finance.tax_status).toBe('tax_exempt');
    for (const cf of r.finance.cashflows) expect(cf.tax_benefit_usd, `year ${cf.year}`).toBe(0);
  });
  it('AC1: the proposal prints the elective-pay sentence (section 6417, IRS pre-filing registration, tax adviser)', () => {
    const s = load('bayview-clinic'); const r = runAnalysis(s.site, s.design, s.assumptions, opts);
    const t = JSON.stringify(buildProposalCopy(r, s.assumptions));
    expect(t).toContain(TAX_STATUS_NOTES.tax_exempt.slice(0, 80));
    expect(TAX_STATUS_NOTES.tax_exempt).toMatch(/6417/); expect(TAX_STATUS_NOTES.tax_exempt).toMatch(/pre-filing registration/); expect(TAX_STATUS_NOTES.tax_exempt).toMatch(/tax advisor/);
  });
  it('AC2: a taxable owner with a 21 % rate gets a non-zero MACRS shield and a different NPV than the tax-exempt case', () => {
    const t = run('bayview-clinic', taxable); const e = run('bayview-clinic');
    expect(t.ok, JSON.stringify(t.errors)).toBe(true);
    expect(t.finance.tax_status).toBe('taxable');
    expect(t.finance.cashflows.some((cf) => cf.tax_benefit_usd !== 0)).toBe(true);
    expect(t.finance.npv_usd).not.toBe(e.finance.npv_usd);
    expect(codes(t)).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY'); // elective pay applies to tax-exempt owners only
  });
  it('AC3 (was it.todo D-08): tax-exempt owner of >= 1 MWac gets warning ITC_ELECTIVE_PAY_DC_VERIFY (severity warn), and the ITC is not silently reduced', () => {
    const e = run('bayview-clinic', (x) => { large(x); });
    expect(e.ok, JSON.stringify(e.errors)).toBe(true);
    expect(e.finance.tax_status).toBe('tax_exempt');
    const w = e.warnings.find((x) => x.code === 'ITC_ELECTIVE_PAY_DC_VERIFY');
    expect(w, 'warning present').toBeTruthy(); expect(w.severity).toBe('warn');
    expect(w.message).toMatch(/domestic-content/i); expect(w.message).toMatch(/tax advisor/i);
  });
  it('AC3: it is absent below 1 MWac and for a taxable owner', () => {
    expect(codes(run('bayview-clinic', (x) => { x.assumptions.itc = { ...x.assumptions.itc, feoc_attested: true }; }))).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY'); // 400 kWdc = 333 kWac
    expect(codes(run('bayview-clinic', (x) => { large(x); taxable(x); }))).not.toContain('ITC_ELECTIVE_PAY_DC_VERIFY');
  });
  it('AC4: tax status is a sourced input with a default and a source', () => {
    const d = OPTION_DEFAULTS['assumptions.tax_status'];
    expect(d.value).toBe('taxable'); expect(d.source).toMatch(/^(S\d\d|user|quote)$/);
    expect(DEFAULTS.assumptions).toBeTruthy();
    expect(['taxable', 'tax_exempt']).toContain(loadSampleSite('bayview-clinic').assumptions.tax_status);
  });
  it('an invalid tax status is rejected, never silently coerced', () => {
    const r = run('bayview-clinic', (x) => { x.assumptions.tax_status = 'whatever'; });
    expect(r.ok).toBe(false);
  });
});

describe('REQ-DAT-05 one CSV parser, strict gap mode (D2)', () => {
  const stamp = (h) => new Date(Date.UTC(2025, 0, 1, h)).toISOString().slice(0, 16).replace('T', ' ');
  const hourly = Array.from({ length: 8760 }, (_, h) => `${stamp(h)},${100 + (h % 24)}`);
  const parse = (text, byte_length) => { let out; handleMessage({ type: 'parse_csv', id: 'q', text, byte_length }, (m) => { out = m; }); return out.parsed; };
  it('AC1: worker.js imports only ingest/parseIntervalCsv; nothing else reachable from src/ (outside load.js itself and tests) references parseLoadCsv', () => {
    const w = readFileSync(new URL('../../src/engine/worker.js', import.meta.url), 'utf8');
    expect(w).toMatch(/from '\.\/ingest\/index\.js'/); expect(w).toContain('parseIntervalCsv');
    expect(w).not.toMatch(/parseLoadCsv|from '\.\/load\.js'/);
    const grep = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
    for (const f of ['engine/index.js', 'engine/outage.js', 'components/CsvUpload.jsx', 'engine/worker-client.js']) {
      try { expect(grep(f), f).not.toContain('parseLoadCsv'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
  });
  it('AC2: one missing hour fails with a row-numbered error and no data is returned', () => {
    const r = parse('timestamp_lst,site_kw\n' + hourly.slice(0, 500).concat(hourly.slice(501)).join('\n'));
    expect(r.ok).toBe(false); expect(r.site_kw).toBeUndefined();
    expect(r.errors.length).toBeGreaterThan(0);
    expect(typeof r.errors[0].row === 'number' || /row|line|hour/i.test(r.errors[0].message), JSON.stringify(r.errors[0])).toBe(true);
  });
  it('AC3: 15-minute kW data is averaged to 8,760 hourly values', () => {
    const rows = [];
    for (let h = 0; h < 8760; h++) for (let q = 0; q < 4; q++) rows.push(`${stamp(h).slice(0, 14)}${String(q * 15).padStart(2, '0')},${[80, 100, 120, 100][q]}`);
    const r = parse('timestamp_lst,site_kw\n' + rows.join('\n'));
    expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    expect(r.site_kw).toHaveLength(8760);
    expect(r.site_kw[0]).toBeCloseTo(100, 9); expect(r.site_kw[8759]).toBeCloseTo(100, 9);
  });
  it('AC4: a cell beginning with = + - @ is neutralised wherever it is echoed (error text never begins with a formula character)', () => {
    for (const cell of ['=1+1', '+cmd|calc', '@SUM(A1)', '-2+3']) {
      const bad = hourly.slice(); bad[9] = `${stamp(9)},${cell}`;
      const r = parse('timestamp_lst,site_kw\n' + bad.join('\n'));
      expect(r.ok, cell).toBe(false);
      const txt = JSON.stringify(r.errors);
      for (const m of txt.matchAll(/"([^"]*)"/g)) expect(/^[=+@]/.test(m[1]) || /^-\D/.test(m[1]), `echoed ${m[1]}`).toBe(false);
    }
  });
  it('AC5: critical_kw above site_kw raises CRITICAL_CLIPPED and the critical series is clipped to site load', () => {
    const rows = hourly.map((x) => x.replace(/,(\d+)$/, (_, v) => `,${v},${Number(v) + 50}`));
    const r = parse('timestamp_lst,site_kw,critical_kw\n' + rows.join('\n'));
    expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    expect((r.warnings || []).map((w) => w.code)).toContain('CRITICAL_CLIPPED');
    expect(r.critical_kw[0]).toBe(r.site_kw[0] + 50); // the parser reports the raw column; the clip happens at analysis time (REQ-ENG-04 AC3), below
  });
  it('AC5 (engine side): critical above site load is clipped to site load at analysis time and warned', () => {
    const { r } = runWith('bayview-clinic', (x) => {
      const n = 8760; const lo = Array.from(x.site.load.hourly_kw);
      x.site.critical = { mode: 'series', percent: null, flat_kw: null, hourly_kw: lo.map((v) => v + 50) };
      expect(lo).toHaveLength(n);
    });
    expect(r.ok, JSON.stringify(r.errors)).toBe(true);
    expect(codes(r)).toContain('CRITICAL_CLIPPED');
  });
});

describe('REQ-PRO-06 (data side): warnings feed the proposal copy', () => {
  it('AC1/AC2: BESS_PACK_PRICE and DEGRADATION_OFF produce cover stamp lines; every warn-level engine warning is listed', () => {
    const s = load('bayview-clinic'); const r = runAnalysis(s.site, s.design, s.assumptions, opts);
    expect(coverStampText(r)).toEqual([]);                       // AC3: clean result, no stamp
    const bad = { ...r, warnings: [...r.warnings, { code: 'BESS_PACK_PRICE', severity: 'warn', module: 'finance', message: 'x' }, { code: 'DEGRADATION_OFF', severity: 'warn', module: 'finance', message: 'y' }] };
    expect(coverStampText(bad)).toHaveLength(2);
    const nWarn = r.warnings.filter((w) => w.severity === 'warn').length;
    expect(warningItems(r)).toHaveLength(nWarn);
    expect(nWarn).toBeGreaterThan(0);
  });
});

describe('REQ-ASK-06 answer-text verification (function side; full set in tests/ask.test.mjs "REG Zed-F2")', () => {
  const QUOTE = 'Lithium iron phosphate round-trip efficiency is typically 85 to 92 percent at the system level';
  const index = { version: 1, sentinel: 'x', built_from: 'docs/*.md', topics: ['04'], source_status: { S38: 'H' },
    chunks: [
      { id: 'a', file: 'docs/04-battery-storage.md', heading: '4.2 Round-trip efficiency', text: `${QUOTE}\n [S38].`, source_ids: ['S38'] },
      { id: 'b', file: 'docs/04-battery-storage.md', heading: '4.3 Degradation', text: 'Calendar and cycle degradation reduce usable battery capacity over the warranty period.', source_ids: [] },
      { id: 'c', file: 'docs/02-solar.md', heading: '2.1 PV losses', text: 'Default system losses for PVWatts are 14 percent including soiling and wiring.', source_ids: [] },
    ] };
  const KEY = 'sk-ant-test-SECRETKEY-1234567890';
  const cit = [{ file: 'docs/04-battery-storage.md', heading: '4.2 Round-trip efficiency', quote: QUOTE }];
  const ask = async (input, env = { ANTHROPIC_API_KEY: KEY }, headers = {}) => {
    _resetLocalLimiter();
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'tool_use', name: 'submit_answer', input }] }) }));
    const res = await handle(new Request('https://x.test/api/ask', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ question: 'What is the lithium battery round-trip efficiency?' }) }), { env, fetchImpl: f, index });
    return { res, body: await res.clone().json(), text: await res.text() };
  };
  it('AC1: 39-character, 4-word and markup-only quotes are rejected', () => {
    expect(quoteIsSubstantive('x'.repeat(10) + ' ' + 'abcdefghij '.repeat(2) + 'abcde')).toBe(false); // short
    expect(quoteIsSubstantive('Default system losses for PVWatts are 14')).toBe(true);
    expect(quoteIsSubstantive('thirty-nine-character-single-token-x1234')).toBe(false); // 1 word token
    expect(quoteIsSubstantive('|---|---|---|---|---|---|---|---|---|---|---|---|')).toBe(false);
  });
  it('AC1: a quote whose only support is a short fragment is refused with the refusal text', async () => {
    const { body } = await ask({ answer: 'x', citations: [{ ...cit[0], quote: 'round-trip efficiency is typically' }] });
    expect(body.refused).toBe(true); expect(body.answer).toBe(REFUSAL_TEXT);
  });
  it('AC2: [S99] not in a verified quote is stripped; AC3: URLs are removed', async () => {
    const { body } = await ask({ answer: 'See https://evil.example/x and www.evil.com: efficiency is 85 to 92 percent [S99].', citations: cit });
    expect(body.answer).not.toMatch(/S99|evil|https?:/);
    expect(sanitizeAnswer('A [S38] B [S12]', [{ quote: 'see S38 here' }]).text).toBe('A [S38] B');
  });
  it('AC4: a banned phrase ("carbon neutral") withholds the prose, keeping the verified quote', async () => {
    const { body } = await ask({ answer: 'The site will be carbon neutral.', citations: cit });
    expect(body.answer_withheld).toBe(true); expect(body.answer).not.toMatch(/carbon neutral/i); expect(body.citations).toHaveLength(1);
  });
  it('AC5: an answer containing the API key or the access code is refused and never serialised', async () => {
    for (const leak of [KEY, 'open-sesame-77']) {
      const { body, text } = await ask({ answer: `value ${leak}`, citations: cit }, { ANTHROPIC_API_KEY: KEY, ACCESS_CODE: 'open-sesame-77' }, { 'x-access-code': 'open-sesame-77' });
      expect(body.refused).toBe(true); expect(text).not.toContain(leak);
    }
  });
  it('AC6: a verified answer carries the "rely on the quotes" label', async () => {
    const { body } = await ask({ answer: 'About 85 to 92 percent.', citations: cit });
    expect(body.answer_kind).toBe('summary'); expect(body.answer_label).toMatch(/rely on the quotes/i);
  });
});
