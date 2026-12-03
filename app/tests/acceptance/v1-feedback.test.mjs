// v1-FEEDBACK ACCEPTANCE (app/docs/v1-feedback.md, 15 items). End-to-end on the REAL Tampa Result: sample site -> runAnalysis ->
// buildProposalCopy -> renderToStaticMarkup(Proposal). No network, no keys. Items 13 and 15 live in the Study / Resources UI; their
// browser-level tests are Study.test.jsx / studyModel.test.js / Resources.test.jsx (named "REG v1-feedback #13 / #15"); here we pin the
// engine/schema half of #13. Owner: qa-test-engineer (Hana).
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { loadSampleSite } from '../../src/data/sample-site/index.js';
import { runAnalysis } from '../../src/engine/index.js';
import { LOAD_TIERS_V1 } from '../../src/engine/schema.js';
import { describeLoadTier } from '../../src/engine/load.js';
import { buildProposalCopy } from '../../src/proposal/copy.js';
import { CODE_ITEMS } from '../../src/content/codes.js';
import Proposal from '../../src/proposal/Proposal.jsx';

const BRAND = { company_name: 'QA Co', logo_data_url: null, accent_color: '#1a5fb4', date_iso: '2026-12-03' };
const decode = (h) => h.replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const textOf = (html) => decode(html.replace(/<[^>]*>/g, '\n')).split('\n').map((x) => x.trim()).filter(Boolean);
const count = (hay, needle) => hay.split(needle).length - 1;

const s = loadSampleSite('tampa-outpatient-real');
const result = runAnalysis(s.site, s.design, s.assumptions);
const copy = buildProposalCopy(result, s.assumptions);
const render = (prepared_for, res = result, a = s.assumptions) =>
  renderToStaticMarkup(React.createElement(Proposal, { result: res, assumptions: a, branding: { ...BRAND, prepared_for } }));
const html = render('');
const lines = textOf(html);
const page = lines.join('\n');
const claimText = copy.sections.flatMap((x) => [...x.paragraphs, ...x.claims.flatMap((c) => [c.text, c.caveat ?? ''])]).join('\n');
const everything = `${page}\n${JSON.stringify(copy)}`;

describe('v1-feedback acceptance on the real Tampa result', () => {
  it('precondition: Tampa result is ok, begin-construction 2027-04-01, survival 1.0, N-1 0.9097 (v3 spinning reserve; not genset-dependent), worst start at the cap', () => {
    expect(result.ok).toBe(true);
    expect(s.assumptions.itc.begin_construction).toBe('2027-04-01');
    expect(result.outage.fraction_survived).toBe(1);
    expect(result.outage.fraction_survived_without_genset).toBeCloseTo(0.9097, 4);
    expect(result.outage.genset_dependent).toBe(false);
    expect(result.outage.worst_survived_h).toBe(336);
  }, 60000);

  it('REG v1-feedback #1 the solar deadline text is the binding version, never "No solar deadline banner", and does not contradict itself', () => {
    expect(everything).not.toContain('No solar deadline banner');
    expect(page).toMatch(/construction begins after July 4, 2026, so the system must be placed in service by December 31, 2027/);
    expect(page).not.toMatch(/no solar deadline/i);
  });
  it('REG v1-feedback #1b flipping begin-construction to before July 4, 2026 does not print the "begins after July 4" binding sentence', () => {
    const t = loadSampleSite('tampa-outpatient-real');
    t.assumptions.itc.begin_construction = '2026-05-01';
    const r = runAnalysis(t.site, t.design, t.assumptions);
    const p = textOf(render('', r, t.assumptions)).join('\n');
    expect(p).not.toMatch(/construction begins after July 4, 2026/);
    expect(p).not.toContain('No solar deadline banner');
  }, 60000);

  it('REG v1-feedback #2 codes list matches the fixed engine (generator never removed, tank checked against a Class, outdoor fire line)', () => {
    const all = CODE_ITEMS.map((c) => c.item).join('\n');
    expect(all).not.toMatch(/may recommend removing/i);
    expect(all).not.toMatch(/does not check the tank/i);
    expect(all).not.toMatch(/fire-protection cost line only for indoor/i);
    expect(all).toMatch(/never removes an existing generator/i);
    expect(all).toMatch(/checks the tank run time against that Class/i);
    expect(all).toMatch(/both indoor and outdoor siting/i);
    expect(everything).not.toContain('may recommend removing');
  });

  it('REG v1-feedback #3 both BESS fire fractions (indoor 0.05 and outdoor 0.03) are in the assumptions table, and the outdoor one is the one in the Result provenance', () => {
    const rowOf = (re) => { const i = lines.findIndex((l) => re.test(l)); return i < 0 ? null : lines.slice(i, i + 4); };
    const indoor = rowOf(/^BESS fire protection, indoor siting/);
    const outdoor = rowOf(/^BESS fire protection, outdoor siting/);
    expect(indoor, 'indoor row').toBeTruthy(); expect(outdoor, 'outdoor row').toBeTruthy();
    expect(indoor[1]).toBe('0.05'); expect(outdoor[1]).toBe('0.03');
    expect(result.provenance.find((p) => p.key === 'assumptions.capex.bess_fire_fraction_outdoor')?.value).toBe(0.03);
    expect(result.design.bess.siting).toBe('outdoor');
    expect(everything).not.toMatch(/share of BESS capex, indoor siting\)/); // the old, mislabelled single row
  });

  it('REG v1-feedback #4 the cost basis ($1,479,475, used for NPV) and the proposed price (with markup) are labelled and explained', () => {
    expect(page).toContain('Engine cost basis (used for NPV): $1,479,475');
    expect(page).not.toMatch(/installed cost before incentives/i);
    expect(page).toMatch(/proposed price is the engine cost basis plus contingency and markup/i);
    // Superseded by owner decision D-v2-2 (v2.1): headline economics now use the proposed price;
    // the engine cost-basis NPV is shown for reference.
    expect(page).toMatch(/headline economics use the proposed price/i);
    expect(page).toMatch(/net present value at the engine cost basis is shown for reference/i);
    expect(copy.costBasisNote).toMatch(/NPV|net present value/i);
    expect(copy.costBasisNote).toMatch(/contingency/i); // red-team F-5
    expect(result.finance.capex_total_usd).toBeCloseTo(1479475, 0);
  });

  it('REG v1-feedback #5 worst start at the 336 h simulation cap reads "at least 336 hours (the longest outage simulated)"', () => {
    expect(result.outage.worst_survived_h).toBe(336);
    expect(page).toContain('at least 336 hours (the longest outage simulated)');
    expect(claimText).toContain('at least 336 hours');
    expect(page).not.toMatch(/(?<!at least )336 hours/);
  });

  it('REG v1-feedback #6 the N-1 (single-failure) figure 91% (0.9097; v3: was 91.1% before the 10 % spinning reserve) is shown although the site is not genset-dependent', () => {
    expect(result.outage.genset_dependent).toBe(false);
    expect(copy.sections.flatMap((x) => x.claims).map((c) => c.resultKey)).toContain('outage.fraction_survived_without_genset');
    expect(page).toContain('(single-failure check): 91%');
    expect(count(page, 'check): 91%')).toBeGreaterThanOrEqual(2); // executive summary and resilience section
    expect(page).not.toMatch(/single point of failure/i); // not genset-dependent, so no SPOF wording
  });

  it('REG v1-feedback #7 the screening sentence is on the cover exactly once (plus one line in Assumptions), not in every section', () => {
    expect(copy.screeningLine).toBeTruthy();
    const sentence = copy.screeningLine;
    expect(count(page, sentence)).toBe(2); // cover banner + the single Assumptions line
    const execIdx = lines.indexOf('Executive summary');
    expect(execIdx).toBeGreaterThan(0);
    const cover = lines.slice(0, execIdx).join('\n');
    expect(count(cover, sentence)).toBe(1);
    const afterCover = lines.slice(execIdx).join('\n');
    expect(count(afterCover, sentence)).toBe(1);
    expect(afterCover.indexOf(sentence)).toBeGreaterThan(afterCover.indexOf('Solar profile:')); // that one line sits in Assumptions
    expect(JSON.stringify(copy.sections)).not.toContain(sentence); // not baked into sections' paragraphs or claims
  });

  it('REG v1-feedback #8 the resilience caveat is one section caveat, not repeated under every bullet', () => {
    const cav = copy.sectionCaveats.resilience;
    expect(cav).toMatch(/typical weather year/i);
    expect(count(page, cav)).toBe(1);
    // Resilience claims: no caveat at all. Exec-summary survival claims: only the short pointer (red-team F-4), never the 4-sentence caveat.
    for (const c of copy.sections.find((x) => x.id === 'resilience').claims.filter((k) => /^outage\./.test(k.resultKey))) expect(c.caveat).toBeNull();
    for (const c of copy.sections.find((x) => x.id === 'executive_summary').claims.filter((k) => /^outage\.fraction_survived/.test(k.resultKey))) {
      expect(c.caveat).toBe('Typical weather year; generator failures not modelled; see Resilience.');
      expect(c.caveat).not.toContain(cav);
    }
  });

  it('REG v1-feedback #9 no "[synthetic]" tag, the tier is "modelled (public NREL data)" and shown once on the cover', () => {
    expect(everything).not.toContain('[synthetic]');
    expect(result.labels.load_tier).toBe('modelled');
    expect(copy.dataTier.label).toBe('modelled (public NREL data)');
    expect(copy.dataTier.note).toMatch(/Load source: .*NREL/); // note carries labels.load_source_label
    const cover = lines.slice(0, lines.indexOf('Executive summary'));
    expect(cover.filter((l) => l === 'modelled (public NREL data)').length).toBe(1);
    expect(page).not.toMatch(/\[(modelled|synthetic|L1|L2)\]/);
  });

  it('REG v1-feedback #10 the six engineering studies are listed once; the bare sentence is not the whole section body', () => {
    expect(copy.engineeringStudies.map((x) => x.title)).toEqual(['Protection coordination', 'Arc-flash', 'Short-circuit', 'Stability', 'Interconnection impact', 'Structural']);
    for (const t of copy.engineeringStudies) expect(count(page, t.text), t.title).toBe(1);
    expect(lines.filter((l) => /^Engineering studies still required\.?$/.test(l)).length).toBe(1); // one heading/lead, not repeated
    const copyStr = JSON.stringify(copy.sections);
    expect(copyStr).not.toMatch(/Engineering studies still required\./);
  });

  it('REG v1-feedback #11 "Prepared for" reads "Not specified" unless a client is entered (never the site name)', () => {
    const i = lines.indexOf('Prepared for');
    expect(i).toBeGreaterThan(-1);
    expect(lines[i + 1]).toBe('Not specified');
    const withClient = textOf(render('Acme Hospital'));
    expect(withClient[withClient.indexOf('Prepared for') + 1]).toBe('Acme Hospital');
    const blankSpaces = textOf(render('   '));
    expect(blankSpaces[blankSpaces.indexOf('Prepared for') + 1]).toBe('Not specified');
  });

  it('REG v1-feedback #12 battery cycle fade 0.000035 is shown (not 0) and every assumption row has a status (H/M/V or user), never "not shown"', () => {
    const i = lines.indexOf('Battery cycle fade per full equivalent cycle');
    expect(i).toBeGreaterThan(-1);
    expect(lines.slice(i + 1, i + 5)).toEqual(['0.000035', 'fraction/FEC', 'S39', 'M']);
    expect(page).not.toContain('not shown');
    expect(lines.slice(lines.indexOf('Discount rate (nominal)'), lines.indexOf('Discount rate (nominal)') + 5)).toEqual(['Discount rate (nominal)', '0.07', 'fraction', 'S18', 'M']); // S18 was "not shown"
    // every provenance row with an S## has a status cell H/M/V next to it
    for (const p of result.provenance.filter((x) => /^S\d+$/.test(x.source))) {
      const label = lines.indexOf(p.label);
      expect(label, p.label).toBeGreaterThan(-1);
      expect(lines[label + 3]).toBe(p.source);
      expect(lines[label + 4], `${p.label} ${p.source}`).toMatch(/^[HMV]$/);
    }
  });

  it('REG v1-feedback #13 (engine/schema half) the modelled tier is a valid upload label, screening, and never "synthetic" for Tampa', () => {
    expect(LOAD_TIERS_V1).toContain('modelled');
    expect(describeLoadTier('modelled').screening).toBe(true);
    expect(s.site.load.tier).toBe('modelled');
    expect(result.labels.load_tier).toBe('modelled');
  });

  it('REG v1-feedback #14 the emissions-by-method table has 3 rows: location-based, avoided, on-site change', () => {
    const t = html.slice(html.indexOf('Emissions by method (tonnes CO2e per year)')); // caption renamed by red-team F-6
    expect(html).toContain('Emissions by method (tonnes CO2e per year)');
    const body = t.slice(t.indexOf('<tbody>'), t.indexOf('</tbody>'));
    const rows = body.match(/<tr>/g) ?? [];
    expect(rows.length).toBe(3);
    const text = textOf(body);
    expect(text).toEqual(expect.arrayContaining(['Location-based (eGRID total output)', 'Estimated avoided (eGRID non-baseload)', 'On-site generator combustion (change from the existing site)']));
    expect(text).toEqual(expect.arrayContaining(['280.6 t', '119.6 t', '234.6 t', '5.9 t', '0 t']));
  });

  it('REG v1-feedback #15 (proposal side) the privacy/data-handling text is not duplicated in the proposal; the Resources page test is Resources.test.jsx', () => {
    const para = (page.match(/Nothing is uploaded\./g) ?? []).length;
    expect(para).toBeLessThanOrEqual(1);
  });

  it('REG v1-feedback banned phrases: none of the stale v1 phrases appear anywhere in copy or render', () => {
    for (const ph of ['No solar deadline banner', '[synthetic]', 'not shown', 'may recommend removing']) expect(everything, ph).not.toContain(ph);
  });
});
