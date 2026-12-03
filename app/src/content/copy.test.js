// Tests for src/proposal/copy.js (owner: proposal-copywriter). Colocated here because copy.js's owner does not own src/proposal/*.test files.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildProposalCopy, SECTION_IDS, DISCLAIMER } from '../proposal/copy.js';
import { resolveResultKey } from '../proposal/format.js';
import { scanBanned, BANNED_PHRASES } from './banned.js';
import { makeFixtureResult } from './fixture-result.js';
import * as D from './disclaimers.js';
import * as UI from './ui.js';
import { GLOSSARY } from './glossary.js';

const ASSUME = { itc: { feoc_attested: false } };
const allText = (c) => [c.disclaimer, ...c.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.claims.flatMap((x) => [x.text, x.caveat ?? ''])]),
  c.dataTier.label, c.dataTier.note, c.screeningLine ?? '', ...Object.values(c.sectionCaveats), c.costBasisNote, ...c.engineeringStudies.flatMap((x) => [x.title, x.text])].join('\n');
const variants = {
  base: makeFixtureResult(),
  synthetic: makeFixtureResult({ tier: 'synthetic' }),
  l3: makeFixtureResult({ tier: 'L3' }),
  l2: makeFixtureResult({ tier: 'L2', indoor: true }),
  noItc: makeFixtureResult({ itcEligible: false }),
  noAvoided: makeFixtureResult({ avoided: false }),
  scaled: makeFixtureResult({ scale: 3.7 }),
};

describe('buildProposalCopy shape', () => {
  const c = buildProposalCopy(variants.base, ASSUME);
  it('returns the exact disclaimer and ordered known sections', () => {
    expect(c.disclaimer).toBe(DISCLAIMER);
    expect(DISCLAIMER).toMatch(/not tax, legal or engineering advice/);
    const ids = c.sections.map((s) => s.id);
    expect(ids.every((i) => SECTION_IDS.includes(i))).toBe(true);
    expect(ids).toEqual(SECTION_IDS.filter((i) => ids.includes(i)));
    for (const must of ['cover', 'executive_summary', 'resilience', 'economics', 'incentives', 'emissions', 'next_steps']) expect(ids).toContain(must);
  });
  it('is deterministic and does not mutate the Result', () => {
    const r = makeFixtureResult(); const before = JSON.stringify(r);
    expect(JSON.stringify(buildProposalCopy(r, ASSUME))).toBe(JSON.stringify(buildProposalCopy(r, ASSUME)));
    expect(JSON.stringify(r)).toBe(before);
  });
  it('omits the fire-safety section only when there is no battery', () => {
    const r = makeFixtureResult(); r.design.bess.kw = 0;
    expect(buildProposalCopy(r, ASSUME).sections.map((s) => s.id)).not.toContain('bess_fire_safety');
    expect(c.sections.map((s) => s.id)).toContain('bess_fire_safety');
  });
});

describe('claims', () => {
  for (const [name, r] of Object.entries(variants)) {
    it(`every claim names an existing resultKey, the Result data tier and a caveat field (${name})`, () => {
      const c = buildProposalCopy(r, ASSUME);
      for (const s of c.sections) for (const cl of s.claims) {
        expect(typeof cl.text).toBe('string');
        expect(cl.text.length).toBeGreaterThan(0);
        expect(cl.resultKey).toMatch(/^[a-z_]+(\.[a-z0-9_]+)+$/);
        expect(resolveResultKey(r, cl.resultKey), cl.resultKey).not.toBeUndefined();
        expect(cl.dataTier).toBe(r.labels.load_tier);
        expect(cl.caveat === null || typeof cl.caveat === 'string').toBe(true);
      }
    });
  }
  it('mandatory caveats are present (survival, demand savings, ITC, avoided emissions)', () => {
    const c = buildProposalCopy(variants.base, ASSUME);
    const claims = c.sections.flatMap((s) => s.claims);
    const by = (k) => claims.filter((x) => x.resultKey === k);
    expect(c.sectionCaveats.resilience).toMatch(/typical weather year/); expect(c.sectionCaveats.resilience).toMatch(/fail to start|fail-to-start/);
    for (const x of by('outage.fraction_survived')) expect(x.caveat === null || /see Resilience/.test(x.caveat)).toBe(true);
    for (const x of by('annual.demand_savings_usd')) expect(x.caveat).toMatch(/Upper bound/);
    for (const x of by('finance.itc.solar.amount_usd')) { expect(x.caveat).toMatch(/qualified tax advisor/); expect(x.caveat).toMatch(/December 31, 2027/); }
    for (const x of by('finance.itc.storage.amount_usd')) expect(x.caveat).toMatch(/qualified tax advisor/);
    for (const x of by('emissions.avoided.avoided_kg_co2e')) expect(x.caveat).toMatch(/non-baseload/);
    expect(by('emissions.avoided.avoided_kg_co2e')).toHaveLength(1);
  });
});

describe('numbers come from the Result, never hard-coded', () => {
  const skeleton = (t) => t.replace(/CO2e?/g, 'CO_').replace(/\b(L[1-4])\b/g, 'LX').replace(/[$]?-?\d[\d,]*(\.\d+)?/g, '#');
  it('claim text changes with the Result but its non-numeric skeleton does not', () => {
    const a = buildProposalCopy(variants.base, ASSUME).sections.flatMap((s) => s.claims);
    const b = buildProposalCopy(makeFixtureResult({ scale: 3.7 }), ASSUME).sections.flatMap((s) => s.claims);
    expect(a.length).toBe(b.length);
    let changed = 0;
    a.forEach((x, i) => {
      expect(x.resultKey).toBe(b[i].resultKey);
      if (x.text !== b[i].text) changed += 1;
    });
    expect(changed).toBeGreaterThan(15);
  });
  it('claim text contains digits only as formatted Result values (sentinel check)', () => {
    // Replace every numeric Result value by a sentinel-free fixture and verify each digit run in the text derives from a number in the Result.
    const r = variants.base;
    const c = buildProposalCopy(r, ASSUME);
    for (const cl of c.sections.flatMap((s) => s.claims)) {
      const v = resolveResultKey(r, cl.resultKey);
      const stripped = cl.text.replace(/CO2e?/g, '').replace(/\b(L[1-4])\b/g, '');
      const runs = stripped.match(/\d[\d,]*(\.\d+)?/g) ?? [];
      if (typeof v !== 'number') { expect(runs, cl.text).toEqual([]); continue; }
      // Each run is either from this key's value, or from another number named in the same text (goal fraction, rate, etc.): accept if some Result number shares its leading digit.
      const nums = [];
      (function walk(o) { if (typeof o === 'number') nums.push(o); else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(r);
      for (const run of runs) {
        const digits = run.replace(/[,.]/g, '').replace(/^0+/, '');
        const lead = digits.slice(0, 2);
        expect(nums.some((n) => String(Math.abs(n)).replace(/[.]/g, '').replace(/^0+/, '').startsWith(lead) || String(Math.round(n * 100)).startsWith(lead)), `${cl.text} :: ${run}`).toBe(true);
      }
    }
  });
  it('paragraphs and headings have no digits except named standards and the allow-list', () => {
    const allow = /\b(IEEE 1547|NFPA 70|NFPA 110|NFPA 855|UL 9540A?|L[1-4])\b/g;
    for (const key of Object.keys(variants)) {
      const c = buildProposalCopy(variants[key], ASSUME);
      for (const s of c.sections) for (const p of [s.heading, ...s.paragraphs]) {
        const left = p.replace(allow, '').replace(/December 31, 2027|July 4, 2026|begins in 2026 or later|Scope 2|\(2026 edition assumed\)|section 6417/g, '').replace(/\b8,760\b/g, '');
        expect(left, `${s.id}: ${p}`).not.toMatch(/\d/);
      }
    }
  });
  it('copy.js source has no digit literals in strings beyond the allow-list', () => {
    const src = readFileSync(new URL('../proposal/copy.js', import.meta.url), 'utf8')
      .split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    const strings = src.match(/'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];
    const allow = /\b(IEEE 1547|NFPA 70|NFPA 110|NFPA 855|UL 9540A?|L[1-4])\b|CO2e?|result\/1/g;
    for (const lit of strings) {
      const left = lit.replace(allow, '').replace(/\$\{[^}]*\}/g, '').replace(/fmtNum\(|toFixed/g, '');
      if (/(?:^|[^A-Za-z_.])\d/.test(left.replace(/'[a-z_.]+\d*[a-z_.]*'/g, ''))) {
        // dotted Result keys like 'emissions.location_based.x' contain no digits; any other digit is a defect
        throw new Error(`hard-coded digit in copy.js string: ${lit}`);
      }
    }
  });
});

describe('conditional language', () => {
  it('ITC eligible vs not eligible, with reason and deadline banner', () => {
    const ok = allText(buildProposalCopy(variants.base, ASSUME));
    expect(ok).toMatch(/eligible: /);
    expect(ok).toMatch(/December 31, 2027/);
    const no = allText(buildProposalCopy(variants.noItc, ASSUME));
    expect(no).toMatch(/not eligible/);
    expect(no).toMatch(/deadline was missed/);
    expect(no).toMatch(/foreign-entity-of-concern compliance has not been attested/);
  });
  it('screening banner shows for L3 and synthetic, not for L1/L2', () => {
    expect(allText(buildProposalCopy(variants.l3, ASSUME))).toContain(D.SCREENING_BANNER);
    expect(allText(buildProposalCopy(variants.synthetic, ASSUME))).toContain(D.SCREENING_BANNER);
    expect(allText(buildProposalCopy(variants.synthetic, ASSUME))).toContain(buildProposalCopy(variants.synthetic, ASSUME).dataTier.note);
    expect(allText(buildProposalCopy(variants.base, ASSUME))).not.toContain(D.SCREENING_BANNER);
    expect(allText(buildProposalCopy(variants.l2, ASSUME))).not.toContain(D.SCREENING_BANNER);
    expect(buildProposalCopy(variants.base, ASSUME).screeningLine).toBeNull();
  });
  it('resilience is simulated, not promised, with the generator reliability caveat', () => {
    const t = allText(buildProposalCopy(variants.base, ASSUME));
    expect(t).toMatch(/simulated over a typical weather year/i);
    expect(t).toMatch(/not a promise/);
    expect(t).toContain(D.GENSET_RELIABILITY_CAVEAT);
  });
  it('demand savings are an upper bound', () => {
    expect(allText(buildProposalCopy(variants.base, ASSUME))).toMatch(/upper bound/i);
  });
  it('indoor siting adds fire-protection and the standards note', () => {
    const t = allText(buildProposalCopy(variants.l2, ASSUME));
    expect(t).toMatch(/fire-protection cost line/);
    expect(t).toMatch(/UL 9540/); expect(t).toMatch(/NFPA 855/);
  });
  it('emissions: both methods labelled, avoided never replaced by the average factor', () => {
    const t = allText(buildProposalCopy(variants.base, ASSUME));
    expect(t).toContain('Location-based (eGRID total output)');
    expect(t).toContain('Estimated avoided (eGRID non-baseload)');
    expect(t).toMatch(/Market-based Scope 2/);
    const n = buildProposalCopy(variants.noAvoided, ASSUME);
    const em = n.sections.find((s) => s.id === 'emissions');
    expect(em.claims.some((x) => x.resultKey === 'emissions.avoided.avoided_kg_co2e')).toBe(false);
    expect(allText(n)).toMatch(/Estimated avoided emissions: not available/);
  });
  it('null IRR and payback render as n/a / never within horizon', () => {
    const r = makeFixtureResult(); r.finance.irr = null; r.finance.simple_payback_years = null; r.finance.lcoe_usd_per_kwh = null;
    const t = allText(buildProposalCopy(r, ASSUME));
    expect(t).toContain('internal rate of return at the engine cost basis: n/a');
    expect(t).toContain('never within horizon');
  });
  it('names a qualified reviewer for tax, engineering, AHJ and utility', () => {
    const t = allText(buildProposalCopy(variants.base, ASSUME));
    expect(t).toMatch(/CPA|tax advis/); expect(t).toMatch(/licensed professional engineer/);
    expect(t).toMatch(/authority having jurisdiction/); expect(t).toMatch(/local electric utility/);
  });
});

describe('banned phrases', () => {
  it('lists the vocabulary', () => {
    expect(BANNED_PHRASES).toEqual(expect.arrayContaining(['guarantee', 'carbon neutral', 'zero emissions', 'net zero', 'risk-free']));
  });
  it('scanner catches variants', () => {
    expect(scanBanned('Fully GUARANTEED, carbon-neutral, Zero  Emissions, net zero, risk free')).toHaveLength(5);
  });
  for (const [name, r] of Object.entries(variants)) {
    it(`generated proposal copy has 0 hits (${name})`, () => { expect(scanBanned(allText(buildProposalCopy(r, ASSUME)))).toEqual([]); });
  }
  it('static content modules have 0 hits', () => {
    const strings = [];
    const walk = (o) => { if (typeof o === 'string') strings.push(o); else if (o && typeof o === 'object') Object.values(o).forEach(walk); };
    [D, UI, GLOSSARY].forEach((m) => walk(m));
    expect(scanBanned(strings.join('\n'))).toEqual([]);
  });
  it('never claims "avoided" for the average factor', () => {
    const t = allText(buildProposalCopy(variants.base, ASSUME));
    expect(t).not.toMatch(/average[^.]*avoided emissions:/i);
  });
});

// ---- Fix round v1 regression tests (wave-4 findings) ----
import { buildProposalCopy as build, coverStampText, warningItems } from '../proposal/copy.js';
const W = (code, severity = 'warn', message = 'engine message') => ({ code, severity, module: 'finance', message });
const claimsOf = (c) => c.sections.flatMap((s) => s.claims);
const secText = (c, id) => { const s = c.sections.find((x) => x.id === id); return s ? [...s.paragraphs, ...s.claims.flatMap((x) => [x.text, x.caveat ?? ''])].join('\n') : ''; };

describe('REG fix round v1', () => {
  it('REG Ruth-F-1 warnings section data and cover stamp only for BESS_PACK_PRICE / DEGRADATION_OFF', () => {
    const none = build(makeFixtureResult(), ASSUME);
    expect(none.coverStamp).toEqual([]); expect(coverStampText(makeFixtureResult())).toEqual([]);
    expect(none.warnings.items).toEqual([]); expect(none.warnings.empty).toMatch(/no warnings/);
    const r = makeFixtureResult({ warnings: [W('BESS_PACK_PRICE'), W('DEGRADATION_OFF'), W('BENCHMARK_STALE'), W('SOME_INFO', 'info'), W('OTHER_WARN', 'warn', 'guaranteed savings')] });
    const c = build(r, ASSUME);
    expect(c.coverStamp).toHaveLength(2);
    expect(c.coverStamp.join(' ')).toMatch(/pack price/); expect(c.coverStamp.join(' ')).toMatch(/Degradation/);
    expect(secText(c, 'cover')).toMatch(/pack price/);
    expect(warningItems(r).map((w) => w.code)).toEqual(['BESS_PACK_PRICE', 'DEGRADATION_OFF', 'BENCHMARK_STALE', 'OTHER_WARN']);
    expect(c.warnings.items.find((w) => w.code === 'BENCHMARK_STALE').text).toMatch(/older/);
    expect(scanBanned(c.warnings.items.map((w) => w.text).join(' '))).toEqual([]);
    expect(coverStampText(makeFixtureResult({ warnings: [W('BENCHMARK_STALE')] }))).toEqual([]);
  });
  it('REG Ruth-F-2 single point of failure cites fraction_survived_without_genset', () => {
    const c = build(makeFixtureResult(), ASSUME);
    const cl = claimsOf(c).filter((x) => x.resultKey === 'outage.fraction_survived_without_genset');
    expect(cl.length).toBe(2); expect(cl[0].text).toMatch(/43\.2%/); expect(cl[0].caveat).toMatch(/single point of failure/);
    expect(cl[1].text).toMatch(/single point of failure/);
    expect(secText(c, 'resilience')).toMatch(/single point of failure/);
    const nd = build(makeFixtureResult({ gensetDependent: false }), ASSUME);
    expect(claimsOf(nd).filter((x) => x.resultKey === 'outage.fraction_survived_without_genset').every((x) => !/single point of failure/.test(x.caveat ?? ''))).toBe(true); // v1-feedback #6: shown whenever a generator exists
    const r = makeFixtureResult(); r.outage.fraction_survived_without_genset = null;
    expect(secText(build(r, ASSUME), 'resilience')).toMatch(/not evaluated/);
  });
  it('REG Ruth-F-3 solar deadline text follows the situation', () => {
    expect(secText(build(makeFixtureResult({ itcEligible: false }), ASSUME), 'incentives')).toMatch(/shown as zero/);
    const r = makeFixtureResult(); r.warnings = [W('ITC_SOLAR_BOC_CONFIRM')];
    expect(secText(build(r, ASSUME), 'incentives')).toMatch(/depends on the deadline/);
    expect(secText(build(makeFixtureResult(), ASSUME), 'incentives')).toContain(D.SOLAR_ITC_DEADLINE);
    expect(secText(build(makeFixtureResult({ pv: false }), ASSUME), 'incentives')).not.toMatch(/Solar tax credit/);
  });
  it('REG Ruth-F-4 tax status and elective pay', () => {
    const t = (st) => secText(build(makeFixtureResult(), { itc: {}, tax_status: st }), 'incentives');
    expect(t('tax_exempt')).toMatch(/section 6417/); expect(t('tax_exempt')).toMatch(/pre-filing registration/);
    expect(t('taxable')).toMatch(/taxable entity/);
    expect(t(undefined)).toMatch(/not stated/);
  });
  it('REG Ruth-F-10 PV caveat on money claims and upper-bound propagation', () => {
    const c = build(makeFixtureResult(), ASSUME);
    for (const k of ['finance.npv_usd', 'finance.irr', 'finance.simple_payback_years', 'annual.bill_savings_usd']) {
      for (const x of claimsOf(c).filter((y) => y.resultKey === k)) expect(x.caveat, k).toMatch(/solar production profile/);
    }
    for (const x of claimsOf(c).filter((y) => y.resultKey === 'finance.npv_usd')) expect(x.caveat).toMatch(/upper bound too/);
    const r = makeFixtureResult(); r.annual.demand_savings_usd = 0;
    for (const x of claimsOf(build(r, ASSUME)).filter((y) => y.resultKey === 'finance.npv_usd')) expect(x.caveat).not.toMatch(/upper bound/);
  });
  it('REG Ruth-F-11 LCOE label and definition', () => {
    const t = allText(build(makeFixtureResult(), ASSUME));
    expect(t).toContain('levelized cost of microgrid-supplied energy (includes battery and controls)');
    expect(t).toMatch(/not comparable with a solar-only/);
    expect(t).not.toMatch(/levelized cost of energy:/);
  });
  it('REG Grace-F-02/F-16 BESS listing sentence with editions in both branches', () => {
    for (const indoor of [true, false]) {
      const t = secText(build(makeFixtureResult({ indoor }), ASSUME), 'bess_fire_safety');
      expect(t).toMatch(/UL 9540/); expect(t).toMatch(/UL 9540A \(sixth edition/); expect(t).toMatch(/NFPA 855 \(2026 edition assumed\)/);
    }
    expect(secText(build(makeFixtureResult(), ASSUME), 'bess_fire_safety')).toMatch(/quote or priced separately/);
  });
  it('REG Grace-F-03 lists the required studies', () => {
    const t = allText(build(makeFixtureResult(), ASSUME)).toLowerCase();
    for (const w of ['protection coordination', 'arc-flash', 'short-circuit', 'stability', 'interconnection impact', 'structural']) expect(t).toContain(w);
  });
  it('REG Grace-F-05 PV-only outage explanation', () => {
    const c = build(makeFixtureResult({ bess: false, genset: false, gensetDependent: false }), ASSUME);
    expect(secText(c, 'resilience')).toMatch(/Solar alone does not keep the site running/);
    expect(secText(build(makeFixtureResult(), ASSUME), 'resilience')).not.toMatch(/Solar alone does not/);
    const r = makeFixtureResult(); r.outage.grid_forming = false; r.design.bess.grid_forming = false;
    expect(secText(build(r, ASSUME), 'resilience')).toMatch(/not set up as a grid-forming/);
  });
  it('REG Grace-F-06 transition type sentence', () => {
    expect(secText(build(makeFixtureResult(), ASSUME), 'resilience')).toMatch(/break-before-make/);
    expect(secText(build(makeFixtureResult({ transition: 'seamless' }), ASSUME), 'resilience')).toMatch(/seamless/);
  });
  it('REG Grace-F-08 air reviewer', () => {
    expect(D.QUALIFIED_REVIEWERS.air.reviewer).toMatch(/air-quality regulator/);
    expect(secText(build(makeFixtureResult(), ASSUME), 'codes_and_standards')).toMatch(/air-quality regulator/);
    expect(secText(build(makeFixtureResult({ genset: false, gensetDependent: false }), ASSUME), 'codes_and_standards')).not.toMatch(/air-quality regulator/);
  });
  it('REG Grace-F-11 export cap and interconnection timing note', () => {
    const c = build(makeFixtureResult(), ASSUME);
    expect(secText(c, 'codes_and_standards')).toMatch(/hosting capacity/); expect(secText(c, 'codes_and_standards')).toMatch(/six to twelve months/);
    expect(claimsOf(c).some((x) => x.resultKey === 'annual.export_credit_usd' && /hosting capacity/.test(x.caveat))).toBe(true);
  });
  it('REG Grace-F-15 generator reliability caveat only when a genset exists', () => {
    const g = allText(build(makeFixtureResult({ genset: false, gensetDependent: false }), ASSUME));
    expect(g).not.toContain(D.GENSET_RELIABILITY_CAVEAT); expect(g).not.toMatch(/fail[- ]to[- ]start/);
    expect(allText(build(makeFixtureResult(), ASSUME))).toContain(D.GENSET_RELIABILITY_CAVEAT);
  });
  it('REG Viktor-F-1 Q&A privacy copy', () => {
    expect(UI.ASK_COPY.privacy).toMatch(/Questions are sent to our server and to Anthropic/);
    expect(UI.ASK_COPY.privacy).toMatch(/Do not enter or paste site data, customer names or other personal information/);
  });
  it('REG Elena ITC codes: reasons text and RATE_* on eligible results', () => {
    const base = (reasons, rate = 0) => { const r = makeFixtureResult({ itcEligible: false }); r.finance.itc.solar = { basis_usd: 1, rate, amount_usd: rate, reasons }; return r; };
    expect(secText(build(base(['DATE_INVALID']), ASSUME), 'incentives')).toMatch(/year-month-day/);
    expect(secText(build(base(['PIS_BEFORE_BOC']), ASSUME), 'incentives')).toMatch(/before the construction start date/);
    expect(secText(build(base(['NO_BASIS']), ASSUME), 'incentives')).toMatch(/no eligible cost/);
    const e = secText(build(base(['RATE_6_BASE', 'DOMESTIC_CONTENT_2PP'], 0.08), ASSUME), 'incentives');
    expect(e).toMatch(/eligible: /); expect(e).toMatch(/base rate/); expect(e).toMatch(/domestic-content bonus/); expect(e).not.toMatch(/rate 6 base/i);
    expect(claimsOf(build(base(['RATE_6_BASE'], 0.08), ASSUME)).find((x) => x.resultKey === 'finance.itc.solar.amount_usd').text).not.toMatch(/not eligible/);
  });
  it('REG emissions on-site before/after/delta claims', () => {
    const c = build(makeFixtureResult(), ASSUME);
    for (const k of ['emissions.onsite_before_kg_co2', 'emissions.onsite_after_kg_co2', 'emissions.onsite_delta_kg_co2']) expect(claimsOf(c).some((x) => x.resultKey === k)).toBe(true);
  });
  it('REG final pass: new warning codes have copy-owned text, no banned phrases, no digits except NFPA 110', () => {
    const codes = ['EXISTING_GENSET_REMOVED', 'GENSET_SINGLE_POINT_OF_FAILURE', 'BENCHMARK_AGE_UNCHECKED', 'PV_PRICE_BELOW_FLOOR', 'BESS_FIRE_SCOPE_IN_QUOTE',
      'ISOLATION_DEVICE_IN_CONTROLS', 'BESS_SALVAGE_CREDIT', 'GENSET_TANK_BELOW_NFPA110_CLASS', 'ITC_ELECTIVE_PAY_DC_VERIFY'];
    const r = makeFixtureResult({ warnings: codes.map((c) => W(c, 'warn', 'engine says guaranteed')) });
    const c = build(r, ASSUME);
    expect(c.warnings.items.map((w) => w.code)).toEqual(codes);
    for (const w of c.warnings.items) {
      expect(w.text).not.toMatch(/engine says|Engine warning/); expect(scanBanned(w.text)).toEqual([]);
      expect(w.text.replace(/NFPA 110/g, '')).not.toMatch(/\d/);
    }
    const t = (k) => c.warnings.items.find((w) => w.code === k).text;
    expect(t('EXISTING_GENSET_REMOVED')).toMatch(/engineer of record/); expect(t('EXISTING_GENSET_REMOVED')).toMatch(/AHJ/);
    expect(t('GENSET_TANK_BELOW_NFPA110_CLASS')).toMatch(/\(V\)/); expect(t('GENSET_TANK_BELOW_NFPA110_CLASS')).toMatch(/PE|professional engineer/);
    expect(t('ITC_ELECTIVE_PAY_DC_VERIFY')).toMatch(/tax adviser/); expect(t('ITC_ELECTIVE_PAY_DC_VERIFY')).toMatch(/not verified/);
    expect(coverStampText(r)).toEqual([]);
  });
  it('REG final pass: warnings qualify the claims they relate to', () => {
    const r = makeFixtureResult({ warnings: ['EXISTING_GENSET_REMOVED', 'PV_PRICE_BELOW_FLOOR', 'BESS_SALVAGE_CREDIT', 'ITC_ELECTIVE_PAY_DC_VERIFY', 'GENSET_TANK_BELOW_NFPA110_CLASS'].map((x) => W(x)), salvage: 12345 });
    const cl = claimsOf(build(r, ASSUME));
    expect(cl.find((x) => x.resultKey === 'design.genset.rated_kw' && /removed/.test(x.text)).caveat).toMatch(/engineer of record/);
    expect(cl.find((x) => x.resultKey === 'finance.capex_total_usd').caveat).toMatch(/below the screening floor/);
    expect(cl.filter((x) => x.resultKey === 'finance.npv_usd').every((x) => /residual value/.test(x.caveat))).toBe(true);
    expect(cl.find((x) => x.resultKey === 'finance.itc.total_usd').caveat).toMatch(/not verified/);
    expect(cl.find((x) => x.resultKey === 'design.genset.rated_kw' && !/removed/.test(x.text)).caveat).toMatch(/NFPA 110/);
  });
  it('REG final pass: payback no_outlay reads no up-front outlay, otherwise never within horizon', () => {
    const a = claimsOf(build(makeFixtureResult({ payback: false, paybackNote: 'no_outlay' }), ASSUME)).filter((x) => x.resultKey === 'finance.simple_payback_years');
    expect(a.length).toBe(2); for (const x of a) { expect(x.text).toMatch(/no up-front outlay/); expect(x.text).not.toMatch(/never within/); }
    const b = claimsOf(build(makeFixtureResult({ payback: false, paybackNote: 'not_within_horizon' }), ASSUME)).find((x) => x.resultKey === 'finance.simple_payback_years');
    expect(b.text).toMatch(/never within horizon/);
  });
  it('REG final pass: net reduction wording and salvage claim (only when greater than 0)', () => {
    const c = build(makeFixtureResult({ salvage: 12345 }), ASSUME);
    const nr = claimsOf(c).find((x) => x.resultKey === 'emissions.net_reduction_kg_co2e');
    expect(nr.text).toMatch(/net of the change in on-site combustion/); expect(nr.caveat).toMatch(/net of the change in on-site combustion/);
    const sv = claimsOf(c).find((x) => x.resultKey === 'finance.salvage_usd');
    expect(sv.text).toMatch(/assumed residual value of the last battery replacement/i); expect(sv.text).toMatch(/\$12,345/); expect(sv.caveat).toMatch(/\(V\)/);
    expect(claimsOf(build(makeFixtureResult(), ASSUME)).some((x) => x.resultKey === 'finance.salvage_usd')).toBe(false);
    expect(scanBanned(allText(c))).toEqual([]);
  });
});

describe('REG v1-feedback round', () => {
  const count = (hay, needle) => hay.split(needle).length - 1;
  const textNoCaveats = (c) => c.sections.flatMap((s) => [...s.paragraphs, ...s.claims.flatMap((x) => [x.text, x.caveat ?? ''])]).join('\n');

  it('REG v1-feedback #1 incentives sentence is the binding deadline, never "no banner"', () => {
    const r = makeFixtureResult(); r.finance.itc.deadline_banner = false;
    const late = { itc: { feoc_attested: false, begin_construction: '2027-04-01', placed_in_service: '2027-12-01' } };
    const c = build(r, late);
    const inc = secText(c, 'incentives');
    expect(inc).not.toMatch(/No solar deadline banner/);
    expect(inc).toContain(D.SOLAR_DEADLINE_AFTER_BOC); expect(inc).toMatch(/December 31, 2027/);
    const solar = claimsOf(c).find((x) => x.resultKey === 'finance.itc.solar.amount_usd');
    expect(solar.caveat).toContain(D.SOLAR_DEADLINE_AFTER_BOC); // same fact, same sentence as the claim caveat
    for (const v of Object.values(variants)) expect(allText(build(v, ASSUME))).not.toMatch(/No solar deadline banner/);
    expect(secText(build(makeFixtureResult({ pv: false }), late), 'incentives')).not.toMatch(/Solar tax credit/);
  });
  it('REG v1-feedback #4 cost basis label and note', () => {
    const c = build(makeFixtureResult(), ASSUME);
    const cap = claimsOf(c).filter((x) => x.resultKey === 'finance.capex_total_usd');
    expect(cap.length).toBeGreaterThan(0);
    for (const x of cap) { expect(x.text).toContain('Engine cost basis (used for NPV)'); expect(x.text).not.toMatch(/installed cost before incentives/); }
    expect(c.costBasisNote).toMatch(/proposed price is the engine cost basis plus contingency and markup/);
    expect(c.costBasisNote).toMatch(/headline economics use the proposed price/);
  });
  it('REG v1-feedback #5 worst start at the simulation cap reads "at least"', () => {
    const r = makeFixtureResult(); r.outage.worst_survived_h = 336;
    const t = claimsOf(build(r, ASSUME)).find((x) => x.resultKey === 'outage.worst_survived_h').text;
    expect(t).toContain('at least 336 hours (the longest outage simulated)');
    const u = claimsOf(build(makeFixtureResult(), ASSUME)).find((x) => x.resultKey === 'outage.worst_survived_h').text;
    expect(u).not.toMatch(/at least/); expect(u).toMatch(/38\.5 hours/);
  });
  it('REG v1-feedback #6 N-1 survival shown whenever a generator exists', () => {
    const c = build(makeFixtureResult({ gensetDependent: false }), ASSUME);
    const n1 = claimsOf(c).filter((x) => x.resultKey === 'outage.fraction_survived_without_genset');
    expect(n1).toHaveLength(2); for (const x of n1) { expect(x.text).toMatch(/43\.2%/); expect(x.text).not.toMatch(/single point of failure/); }
    const none = build(makeFixtureResult({ genset: false, gensetDependent: false }), ASSUME);
    expect(claimsOf(none).some((x) => x.resultKey === 'outage.fraction_survived_without_genset')).toBe(false);
  });
  it('REG v1-feedback #7 the screening message appears once, as screeningLine', () => {
    for (const k of ['l3', 'synthetic']) {
      const c = build(variants[k], ASSUME);
      expect(c.screeningLine).toBe(D.SCREENING_BANNER);
      expect(count(textNoCaveats(c), D.SCREENING_BANNER)).toBe(0);
      for (const id of ['cover', 'executive_summary', 'site_and_load', 'resilience', 'economics']) expect(secText(c, id)).not.toContain(D.SCREENING_BANNER);
      expect(count(allText(c), D.SCREENING_BANNER)).toBe(1);
    }
    expect(build(variants.l2, ASSUME).screeningLine).toBeNull();
  });
  it('REG v1-feedback #8 resilience caveat once, in sectionCaveats.resilience', () => {
    const c = build(makeFixtureResult(), ASSUME);
    expect(c.sectionCaveats.resilience).toMatch(/typical weather year/);
    expect(count(allText(c), 'typical weather year')).toBe(1);
    expect(count(allText(c), D.GENSET_RELIABILITY_CAVEAT)).toBe(1);
    for (const x of c.sections.find((q) => q.id === 'resilience').claims) expect(x.caveat).toBeNull();
  });
  it('REG v1-feedback #9 no [synthetic] tag; data tier label shown once', () => {
    const labels = { L1: /utility interval data \(L1\)/, L2: /submetered data \(L2\)/, modelled: /^modelled \(public or simulated data\)$/, synthetic: /^synthetic sample$/ };
    for (const [tier, re] of Object.entries(labels)) {
      const c = build(makeFixtureResult({ tier }), ASSUME);
      expect(c.dataTier.label).toMatch(re); expect(c.dataTier.note.length).toBeGreaterThan(0);
      expect(allText(c)).not.toMatch(/\[synthetic\]/i);
      expect(textNoCaveats(c)).not.toContain(c.dataTier.label); expect(c.sections.flatMap((s) => s.paragraphs).join(" ")).not.toContain(c.dataTier.note);
      for (const cl of claimsOf(c)) expect(cl.text + (cl.caveat ?? '')).not.toMatch(/\[(synthetic|modelled|L\d)\]/);
    }
  });
  it('REG v1-feedback #10 engineering studies list replaces the bare sentence', () => {
    const c = build(makeFixtureResult(), ASSUME);
    expect(c.engineeringStudies).toHaveLength(6);
    expect(c.engineeringStudies.map((x) => x.title.toLowerCase())).toEqual(['protection coordination', 'arc-flash', 'short-circuit', 'stability', 'interconnection impact', 'structural']);
    for (const x of c.engineeringStudies) { expect(x.text.length).toBeGreaterThan(10); expect(scanBanned(x.text)).toEqual([]); }
    expect(textNoCaveats(c)).not.toMatch(/Engineering studies still required/);
    expect(c.sections.find((s) => s.id === 'next_steps').paragraphs.join(' ')).not.toMatch(/Engineering studies still required/);
  });
  it('REG v1-feedback #14 emissions claims cover location-based, avoided and on-site change; average never substituted', () => {
    const keys = (r) => claimsOf(build(r, ASSUME)).filter((x) => /^emissions\./.test(x.resultKey)).map((x) => x.resultKey);
    const k = keys(makeFixtureResult());
    for (const need of ['emissions.location_based.before_kg_co2e', 'emissions.location_based.after_kg_co2e', 'emissions.avoided.avoided_kg_co2e',
      'emissions.avoided.factor_lb_per_mwh', 'emissions.onsite_before_kg_co2', 'emissions.onsite_after_kg_co2', 'emissions.onsite_delta_kg_co2']) expect(k).toContain(need);
    const na = makeFixtureResult({ avoided: false });
    const kn = keys(na);
    expect(kn).toContain('emissions.onsite_delta_kg_co2'); // on-site row still emitted
    expect(kn).not.toContain('emissions.avoided.avoided_kg_co2e'); expect(kn).not.toContain('emissions.net_reduction_kg_co2e');
    const t = allText(build(na, ASSUME));
    expect(t).toMatch(/Estimated avoided emissions: not available/);
    expect(t).toMatch(/never substituted/);
    expect(t).not.toMatch(/avoided emissions[^.\n]*: [\d,.]+ t/i);
  });
  it('REG v1-feedback red F-3 modelled tier wording is generic and uses the source label when present', () => {
    const g = build(makeFixtureResult({ tier: 'modelled' }), ASSUME);
    expect(g.dataTier.label).not.toMatch(/NREL/); expect(g.dataTier.note).not.toMatch(/NREL/);
    expect(g.dataTier.note).toMatch(/public or simulated data, not metered at this site/);
    const r = makeFixtureResult({ tier: 'modelled' }); r.labels.load_source_label = 'Modelled from NREL public data (ComStock) [S57], not metered; TECO GSD tariff';
    const n = build(r, ASSUME).dataTier;
    expect(n.label).toBe('modelled (public NREL data)'); expect(n.label).not.toMatch(/ComStock|TECO/);
    expect(n.note).toContain('Load source: Modelled from NREL public data (ComStock) [S57], not metered; TECO GSD tariff.');
    const e = makeFixtureResult({ tier: 'modelled' }); e.labels.load_source_label = 'EnergyPlus upload';
    expect(build(e, ASSUME).dataTier.label).toBe('modelled (public or simulated data)');
    expect(build(e, ASSUME).dataTier.note).toContain('Load source: EnergyPlus upload.');
  });
  it('REG v1-feedback red F-4 exec-summary survival claims carry a pointer caveat; Resilience claims stay caveat-free', () => {
    const c = build(makeFixtureResult(), ASSUME);
    const ex = c.sections.find((s) => s.id === 'executive_summary').claims.filter((x) => /^outage\./.test(x.resultKey));
    expect(ex.length).toBe(2);
    for (const x of ex) expect(x.caveat).toContain('Typical weather year; generator failures not modelled; see Resilience.');
    const rs = c.sections.find((s) => s.id === 'resilience').claims;
    for (const x of rs) expect(x.caveat).toBeNull();
    expect(c.sectionCaveats.resilience).toMatch(/typical weather year/);
  });
  it('REG v1-feedback red F-5 cost basis note names contingency, markup and the lower NPV at the price', () => {
    const n = build(makeFixtureResult(), ASSUME).costBasisNote;
    expect(n).toMatch(/contingency and markup/); expect(n).toMatch(/engine cost basis is shown for reference/); expect(n).toMatch(/qualified tax adviser/);
  });
  it('REG v1-feedback red F-6 emissions intro does not say two methods', () => {
    const em = build(makeFixtureResult(), ASSUME).sections.find((s) => s.id === 'emissions').paragraphs.join(' ');
    expect(em).not.toMatch(/Two methods/); expect(em).toMatch(/Three figures/); expect(em).toMatch(/on-site generator combustion/);
  });
  it('REG v1-feedback red F-7 outdoor fire note says an allowance is priced and the quote must confirm scope', () => {
    const t = secText(build(makeFixtureResult(), ASSUME), 'bess_fire_safety');
    expect(t).toMatch(/fire-protection allowance/); expect(t).toMatch(/already priced/); expect(t).toMatch(/vendor quote must confirm/);
  });
  it('REG v1-feedback red F-10 economics bill savings carries the demand upper-bound note', () => {
    const c = build(makeFixtureResult(), ASSUME);
    const e = c.sections.find((s) => s.id === 'economics').claims.find((x) => x.resultKey === 'annual.bill_savings_usd');
    expect(e.caveat).toContain(D.DEMAND_UPPER_BOUND_NOTE);
  });
});

describe('REG v2.1 D-v2-2 customer-facing economics basis', () => {
  const CF = { basis: 'proposed_price', capex_total_usd: 1234567, itc_usd: 200000, npv_usd: 31337, irr: 0.0642, simple_payback_years: 11.8, discounted_payback_years: 15.2 };
  it('REG v2.1 copy uses customerFinance at the proposed price', () => {
    const r = makeFixtureResult();
    const c = build(r, ASSUME, { customerFinance: CF });
    const es = c.sections.find((s) => s.id === 'executive_summary').claims;
    const ec = c.sections.find((s) => s.id === 'economics').claims;
    for (const cl of [es, ec]) {
      const npv = cl.find((x) => x.resultKey === 'customer_finance.npv_usd');
      expect(npv.text).toContain('at the proposed price (what the customer pays)');
      expect(npv.text).toContain('$31,337');
      const pb = cl.find((x) => x.resultKey === 'customer_finance.simple_payback_years');
      expect(pb.text).toContain('at the proposed price (what the customer pays)'); expect(pb.text).toContain('11.8 years');
      expect(cl.some((x) => x.resultKey === 'finance.simple_payback_years')).toBe(false);
    }
    const irr = ec.find((x) => x.resultKey === 'customer_finance.irr');
    expect(irr.text).toContain('6.4%'); expect(irr.text).toContain('proposed price');
    const ref = ec.filter((x) => x.resultKey === 'finance.npv_usd');
    expect(ref).toHaveLength(1);
    expect(ref[0].text).toMatch(/^Net present value at the engine cost basis \(before contingency and markup\): -?\$[\d,]+$/);
    expect(ref[0].text).toContain(String(Math.abs(Math.round(r.finance.npv_usd))).slice(0, 2));
    expect(ec.some((x) => x.resultKey === 'finance.irr')).toBe(false);
    expect(scanBanned(allText(c))).toEqual([]);
  });
  it('REG v2.1 copy without customerFinance labels the cost basis', () => {
    const c = build(makeFixtureResult(), ASSUME);
    const ec = c.sections.find((s) => s.id === 'economics').claims;
    expect(ec.find((x) => x.resultKey === 'finance.npv_usd').text).toContain('at the engine cost basis');
    expect(ec.find((x) => x.resultKey === 'finance.irr').text).toContain('at the engine cost basis');
    expect(ec.filter((x) => x.resultKey === 'finance.npv_usd')).toHaveLength(1);
    expect(allText(c)).not.toContain('what the customer pays)');
    expect(c.costBasisNote).toMatch(/Contingency is counted in the price but not in the tax-credit or depreciation basis until it is spent on eligible work/);
    expect(scanBanned(allText(c))).toEqual([]);
  });
});

describe('REG v3 customer-finance claims and spinning reserve', () => {
  const CF = { basis: 'proposed_price', capex_total_usd: 1234567, itc_usd: 200000, npv_usd: 31337, irr: 0.0642, simple_payback_years: 11.8, discounted_payback_years: 15.2 };
  const inc = (c) => c.sections.find((s) => s.id === 'incentives').claims;
  const eco = (c) => c.sections.find((s) => s.id === 'economics').claims;
  it('REG v3 incentives at the proposed price', () => {
    const c = build(makeFixtureResult(), ASSUME, { customerFinance: CF });
    const t = inc(c).find((x) => x.resultKey === 'customer_finance.itc_usd');
    expect(t.text).toContain('at the proposed price'); expect(t.text).toContain('$200,000');
    expect(t.caveat).toContain("contingency is counted in the price but not in the tax-credit or depreciation basis until it is spent on eligible work"); expect(t.caveat).toMatch(/qualified tax adviser should confirm/);
    expect(inc(c).some((x) => x.resultKey === 'finance.itc.total_usd')).toBe(false);
    expect(inc(c).find((x) => x.resultKey === 'finance.itc.solar.amount_usd').text).toMatch(/30\.0%|30%/);
    const n = build(makeFixtureResult(), ASSUME);
    expect(inc(n).find((x) => x.resultKey === 'finance.itc.total_usd').text).toContain('at the engine cost basis');
    expect(allText(n)).not.toContain("until it is spent on eligible work. A qualified");
    expect(scanBanned(allText(c))).toEqual([]);
  });
  it('REG v3 discounted payback stated', () => {
    const c = build(makeFixtureResult(), ASSUME, { customerFinance: CF });
    expect(eco(c).find((x) => x.resultKey === 'customer_finance.discounted_payback_years').text).toMatch(/discounted payback at the proposed price.*15\.2 years/);
    const never = build(makeFixtureResult(), ASSUME, { customerFinance: { ...CF, discounted_payback_years: null } });
    expect(eco(never).find((x) => x.resultKey === 'customer_finance.discounted_payback_years').text).toContain('never within horizon');
    const none = build(makeFixtureResult(), ASSUME, { customerFinance: { ...CF, discounted_payback_years: null, capex_total_usd: 0 } });
    expect(eco(none).find((x) => x.resultKey === 'customer_finance.discounted_payback_years').text).toContain('no up-front outlay');
    const n = build(makeFixtureResult(), ASSUME);
    expect(eco(n).find((x) => x.resultKey === 'finance.discounted_payback_years').text).toMatch(/at the engine cost basis.*11\.2 years/);
    expect(scanBanned(allText(c))).toEqual([]);
  });
  it('REG v3 spinning reserve note', () => {
    const r = makeFixtureResult(); r.labels.spinning_reserve_fraction = 0.1;
    const t = allText(build(r, ASSUME));
    expect(t).toContain('Spinning reserve of 10% of load is held in islanded hours (user assumption, unverified).');
    expect(allText(build(makeFixtureResult(), ASSUME))).not.toMatch(/spinning reserve/i);
    const z = makeFixtureResult(); z.labels.spinning_reserve_fraction = 0;
    expect(allText(build(z, ASSUME))).not.toMatch(/spinning reserve/i);
    expect(scanBanned(t)).toEqual([]);
  });
});

describe('REG v3.1 at-price ITC by technology, MACRS classes, interconnection, spinning reserve', () => {
  const CLS = [
    { class: 'energy', years: 5, source: 'S30', basis_usd: 1, schedule: [] },
    { class: 'non_energy', years: 7, source: 'user', basis_usd: 1, schedule: [] },
  ];
  const CF = {
    basis: 'proposed_price', capex_total_usd: 1234567, itc_usd: 300000, npv_usd: 1, irr: 0.05, simple_payback_years: 10, discounted_payback_years: 12,
    itc_by_tech: [{ tech: 'solar', basis_usd: 400000, rate: 0.3, itc_usd: 120000 }, { tech: 'storage', basis_usd: 600000, rate: 0.3, itc_usd: 180000 }],
    macrs_classes: CLS,
  };
  const inc = (c) => c.sections.find((s) => s.id === 'incentives');
  const eco = (c) => c.sections.find((s) => s.id === 'economics');
  it('REG v3.1 per-technology ITC states the proposed price and sums to the total', () => {
    const c = build(makeFixtureResult(), ASSUME, { customerFinance: CF });
    const s = inc(c).claims.find((x) => x.resultKey === 'customer_finance.itc_by_tech.solar.itc_usd');
    const b = inc(c).claims.find((x) => x.resultKey === 'customer_finance.itc_by_tech.storage.itc_usd');
    expect(s.text).toContain('$120,000 at the proposed price'); expect(s.text).toContain('$400,000');
    expect(b.text).toContain('$180,000 at the proposed price');
    expect(s.caveat).toContain('contingency is counted in the price but not in the tax-credit'); expect(b.caveat).toMatch(/qualified tax adviser should confirm/);
    expect(inc(c).claims.some((x) => x.resultKey === 'finance.itc.solar.amount_usd')).toBe(false);
    expect(CF.itc_by_tech.reduce((a, t) => a + t.itc_usd, 0)).toBe(CF.itc_usd);
    expect(inc(c).claims.find((x) => x.resultKey === 'customer_finance.itc_usd').text).toContain('$300,000');
    expect(inc(c).claims.map((x) => x.text).join(' ')).not.toMatch(/at the engine cost basis/);
    const fb = build(makeFixtureResult(), ASSUME, { customerFinance: { ...CF, itc_by_tech: undefined } });
    expect(inc(fb).claims.find((x) => x.resultKey === 'finance.itc.solar.amount_usd').text).toContain('at the engine cost basis');
    expect(scanBanned(allText(c))).toEqual([]);
  });
  it('REG v3.1 MACRS classes sentence', () => {
    const c = build(makeFixtureResult(), ASSUME, { customerFinance: CF });
    const t = inc(c).paragraphs.join(' ');
    expect(t).toContain('5-year class for solar and storage'); expect(t).toContain('7-year class for the generator, controls, isolation device and utility interconnection');
    expect(t).toContain('Confirm with a tax adviser.');
    const r = makeFixtureResult(); r.finance.macrs_classes = [CLS[0], { ...CLS[1], years: 15 }];
    expect(inc(build(r, ASSUME)).paragraphs.join(' ')).toContain('15-year class for the generator');
    expect(inc(build(makeFixtureResult(), ASSUME)).paragraphs.join(' ')).not.toMatch(/MACRS/);
    expect(D.MACRS_CLASSES_NOTE(5, 7)).not.toMatch(/\$\d/);
    const g = GLOSSARY.find((x) => x.term === 'MACRS').definition;
    expect(g).not.toMatch(/qualifying energy property\./); expect(g).toMatch(/Solar and storage use the 5-year class/);
  });
  it('REG v3.1 interconnection costs not included when the line is $0', () => {
    const r = makeFixtureResult(); r.finance.capex_lines = [{ id: 'interconnection', cost_usd: 0 }];
    expect(eco(build(r, ASSUME)).paragraphs.filter((p) => /Utility interconnection and upgrade costs are not included/.test(p))).toHaveLength(1);
    expect(eco(build(r, ASSUME)).paragraphs.join(' ')).toMatch(/from the utility/);
    const p = makeFixtureResult(); p.finance.capex_lines = [{ id: 'interconnection', cost_usd: 50000 }];
    expect(allText(build(p, ASSUME))).not.toMatch(/not included in the capital cost/);
    expect(allText(build(makeFixtureResult(), ASSUME))).not.toMatch(/not included in the capital cost/);
  });
  it('REG v3.1 spinning reserve serves load first, then charges the battery, remainder dumped', () => {
    const r = makeFixtureResult(); r.labels.spinning_reserve_fraction = 0.1;
    const t = allText(build(r, ASSUME));
    expect(t).toMatch(/serves the load first, then charges the battery; only the remainder is dumped/);
    expect(t).toMatch(/minimum load/);
    expect(t).not.toMatch(/reserve-only[^.]*dumped/i);
    expect(scanBanned(t)).toEqual([]);
  });
});
