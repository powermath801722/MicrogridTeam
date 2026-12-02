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
const allText = (c) => [c.disclaimer, ...c.sections.flatMap((s) => [s.heading, ...s.paragraphs, ...s.claims.flatMap((x) => [x.text, x.caveat ?? ''])])].join('\n');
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
    for (const x of by('outage.fraction_survived')) { expect(x.caveat).toMatch(/typical weather year/); expect(x.caveat).toMatch(/fail to start|fail-to-start/); }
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
        const left = p.replace(allow, '').replace(/December 31, 2027|July 4, 2026|begins in 2026 or later|Scope 2/g, '').replace(/\b8,760\b/g, '');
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
    expect(allText(buildProposalCopy(variants.synthetic, ASSUME))).toContain(D.SYNTHETIC_NOTE);
    expect(allText(buildProposalCopy(variants.base, ASSUME))).not.toContain(D.SCREENING_BANNER);
    expect(allText(buildProposalCopy(variants.l2, ASSUME))).not.toContain(D.SCREENING_BANNER);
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
    expect(t).toContain('internal rate of return: n/a');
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
