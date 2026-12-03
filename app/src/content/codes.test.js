// Tests for the codes checklist data (owner: codes-standards-reviewer).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import CODE_ITEMS_DEFAULT, { CODE_ITEMS, REVIEWERS, codeItemsFor } from './codes.js';
import { scanBanned } from './banned.js';

const REQUIRED = ['id', 'item', 'standard', 'edition', 'applies_when', 'who_reviews', 'source', 'status'];
const TAGS = new Set(['always', 'pv', 'bess', 'genset', 'islanding', 'export', 'offgrid']);
const textOf = (it) => [it.item, it.standard, it.edition, it.applies_when, it.title, it.summary].join(' ');

// Phrases that would claim compliance, certification or sign-off by this study.
const CLAIM_PATTERNS = [
  /\b(is|are|was|were|be)\s+(fully\s+)?(code[- ])?compliant\b/i,
  /\bcomplies\b/i,
  /\bcomply with\b(?![^.]*\b(must|confirm|verify)\b)/i,
  /\bmeets? (the )?(code|codes|nfpa|nec|ul|ieee)\b/i,
  /\bin compliance\b/i,
  /\b(has been|is|are) (certified|listed|approved|permitted|stamped)\b/i,
  /\bsigned[- ]off\b/i,
  /\bapproved by\b/i,
  /\bcode[- ]approved\b/i,
  /\bsafe\b/i,
];

describe('CODE_ITEMS shape', () => {
  it('is exported as named and default, non-empty and frozen', () => {
    expect(CODE_ITEMS_DEFAULT).toBe(CODE_ITEMS);
    expect(Array.isArray(CODE_ITEMS)).toBe(true);
    expect(CODE_ITEMS.length).toBeGreaterThanOrEqual(15);
    expect(Object.isFrozen(CODE_ITEMS)).toBe(true);
  });

  it('every item has the required fields with valid values', () => {
    const ids = new Set();
    for (const it of CODE_ITEMS) {
      for (const f of REQUIRED) expect(it[f], `${it.id}.${f}`).toBeTruthy();
      expect(it.id).toMatch(/^CS-\d\d$/);
      expect(ids.has(it.id)).toBe(false);
      ids.add(it.id);
      for (const f of ['item', 'standard', 'edition', 'applies_when', 'title', 'summary']) expect(typeof it[f]).toBe('string');
      expect(['H', 'M', 'V']).toContain(it.status);
      expect(it.source).toMatch(/^(none|S\d\d(; S\d\d)*)$/);
      if (it.source === 'none') expect(it.status).toBe('V');
      expect(Array.isArray(it.who_reviews) && it.who_reviews.length > 0).toBe(true);
      for (const r of it.who_reviews) expect(Object.values(REVIEWERS)).toContain(r);
      expect(it.applies_to.length).toBeGreaterThan(0);
      for (const t of it.applies_to) expect(TAGS.has(t)).toBe(true);
    }
  });

  it('cites only ids that exist in docs/sources.md', () => {
    const p = fileURLToPath(new URL('../../../docs/sources.md', import.meta.url));
    if (!fs.existsSync(p)) return; // app built outside the repo
    const md = fs.readFileSync(p, 'utf8');
    for (const it of CODE_ITEMS) {
      if (it.source === 'none') continue;
      for (const id of it.source.split('; ')) expect(md, `${it.id} cites ${id}`).toMatch(new RegExp(`\\|\\s*${id}\\s*\\|`));
    }
  });

  it('marks unconfirmed editions as V', () => {
    for (const it of CODE_ITEMS) {
      if (/not stated|not in the project sources|not listed in the project sources|unverified/i.test(it.edition)) expect(it.status, it.id).toBe('V');
    }
  });
});

describe('required coverage', () => {
  const all = CODE_ITEMS.map(textOf).join('\n');
  it.each([
    ['IEEE 1547-2018'], ['IEEE 1547.1-2020'], ['UL 1741 Supplement SB'], ['UL 9540A, 6th edition'], ['UL 9540 '],
    ['NFPA 855, 2026 edition'], ['NFPA 110'], ['Article 690'], ['Article 702'], ['Article 705'], ['Article 706'], ['Article 710'],
    ['706.16 was deleted'], ['IEEE 2030.7-2017'], ['IEEE 2030.8-2018'], ['FERC Order No. 2222'], ['Subpart IIII'],
    ['air permit'], ['grid-forming'], ['anti-islanding'],
  ])('mentions %s', (needle) => {
    expect(all).toContain(needle);
  });

  it('names every class of qualified reviewer at least once', () => {
    const used = new Set(CODE_ITEMS.flatMap((it) => it.who_reviews));
    for (const r of Object.values(REVIEWERS)) expect(used.has(r)).toBe(true);
  });
});

describe('no compliance or sign-off claims', () => {
  it.each(CODE_ITEMS.map((it) => [it.id, it]))('%s makes no compliance claim', (_id, it) => {
    const t = textOf(it);
    for (const re of CLAIM_PATTERNS) expect(t, String(re)).not.toMatch(re);
    expect(scanBanned(t)).toEqual([]);
    expect(it.summary).toContain('Not a code-compliance determination.');
    expect(it.summary).toContain('confirm local adoption');
    expect(it.summary).toContain('To be reviewed by:');
  });

  it('the claim patterns do catch compliance wording (self-check)', () => {
    const bad = ['The design is code compliant.', 'The battery complies with NFPA 855.', 'Meets the NEC.', 'Inverters are certified.', 'Signed off by the PE.'];
    for (const s of bad) expect(CLAIM_PATTERNS.some((re) => re.test(s)), s).toBe(true);
  });
});

describe('codeItemsFor', () => {
  it('keeps always-items and filters by design flags', () => {
    const pvOnly = codeItemsFor({ pv: true }).map((i) => i.id);
    expect(pvOnly).toContain('CS-08');
    expect(pvOnly).toContain('CS-17');
    expect(pvOnly).not.toContain('CS-14');
    const gen = codeItemsFor({ genset: true }).map((i) => i.id);
    expect(gen).toEqual(expect.arrayContaining(['CS-14', 'CS-18', 'CS-19']));
    expect(codeItemsFor({}).every((i) => i.applies_to.includes('always'))).toBe(true);
  });
});

// v1-feedback item 2 (PDF p. 15): the codes list must match the fixed engine.
describe('REG v1-feedback #2: codes list matches the fixed engine', () => {
  const byId = (id) => CODE_ITEMS.find((i) => i.id === id);
  const all = CODE_ITEMS.map(textOf).join('\n');

  it('REG v1-feedback #2a: CS-12 no longer says the study may remove an existing generator (D1 / REQ-ENG-16)', () => {
    expect(all).not.toMatch(/may recommend removing/i);
    const t = byId('CS-12').item;
    expect(t).toContain('The sizing search never removes an existing generator');
    expect(t).toMatch(/flagged with a warning/);
    expect(t).toMatch(/still need PE and AHJ confirmation/);
    expect(byId('CS-12').who_reviews).toEqual(expect.arrayContaining([REVIEWERS.pe, REVIEWERS.ahj]));
  });

  it('REG v1-feedback #2b: CS-14 says the tank is checked against an entered NFPA 110 Class, and no Level/Class is assigned (F-07)', () => {
    expect(all).not.toMatch(/does not check the tank against/i);
    const t = byId('CS-14').item;
    expect(t).toMatch(/If a Class is entered, the study checks the tank run time against that Class/);
    expect(t).toMatch(/When no Class is entered \(the default\), the tank is not checked against a Class/);
    expect(t).toMatch(/does not assign a Level or Class/);
  });

  it('REG v1-feedback #2c: CS-07 says the fire-protection cost line covers indoor and outdoor siting, with no design of setbacks, suppression or detection (F-02/F-13)', () => {
    expect(all).not.toMatch(/only for indoor siting/i);
    const t = byId('CS-07').item;
    expect(t).toMatch(/fire-protection cost line for both indoor and outdoor siting/);
    expect(t).toMatch(/an indoor fraction and an outdoor fraction/);
    expect(t).toMatch(/does not design setbacks, suppression or detection/);
    expect(t).toMatch(/Confirm the fire-protection scope in the vendor quote/);
    expect(byId('CS-07').edition).toBe('NFPA 855, 2026 edition');
  });

  it('REG v1-feedback #2d: the human-readable checklist carries the same facts and drops the stale ones', () => {
    const p = fileURLToPath(new URL('../../docs/codes-checklist.md', import.meta.url));
    const md = fs.readFileSync(p, 'utf8');
    expect(md).not.toMatch(/not checked in v1 \|/);
    expect(md).not.toMatch(/Outdoor: no listing text, no cost line/);
    expect(md).toMatch(/sizing search never removes an existing genset/);
    expect(md).toMatch(/when no Class is entered/);
    expect(md).toMatch(/does not assign a Level or Class/);
    expect(md).toMatch(/does not design setbacks, suppression or detection/);
  });

  it('REG v1-feedback red F-2 CS-12 does not claim an entered design can never remove the generator', () => {
    const t = byId('CS-12').item;
    expect(t).not.toMatch(/\bThe study never removes\b/);
    expect(t).toMatch(/sizing search never removes/);
    expect(t).toMatch(/design entered without the existing generator[^.]*is still simulated[^.]*flagged with a warning/);
    expect(byId('CS-12').who_reviews).toEqual(expect.arrayContaining([REVIEWERS.pe, REVIEWERS.ahj]));
  });
});
