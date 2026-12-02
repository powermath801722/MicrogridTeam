// Warning placement helpers for the proposal (owner: proposal-export-engineer). Ruth F-1, Grace F-14.
// Pure, deterministic; engine text is shown as given (React text nodes only). No arithmetic.
import * as copyMod from './copy.js';

export const STAMP_CODES = Object.freeze(['BESS_PACK_PRICE', 'DEGRADATION_OFF']);

// Fallback stamp text, used until/unless the copywriter's helper (copy.js export `coverStampText`) exists.
const STAMP_FALLBACK = Object.freeze({
  BESS_PACK_PRICE: 'The battery cost entered looks like a pack price, not an installed price; costs and returns in this proposal may be understated.',
  DEGRADATION_OFF: 'Degradation of the solar array and battery was switched off; later-year savings and returns are overstated.',
});

/** All warnings of severity 'warn', in engine order. */
export function warnItems(result) {
  const list = Array.isArray(result?.warnings) ? result.warnings : [];
  return list.filter((w) => w && w.severity === 'warn' && typeof w.code === 'string');
}

/** Cover stamp lines (array of strings); empty when neither stamp code is present. */
export function coverStampLines(result) {
  const present = new Set(warnItems(result).map((w) => w.code));
  const codes = STAMP_CODES.filter((c) => present.has(c));
  if (!codes.length) return [];
  if (typeof copyMod.coverStampText === 'function') {
    const t = copyMod.coverStampText(result);
    if (typeof t === 'string' && t.trim()) return [t];
    if (Array.isArray(t) && t.length) return t.filter((x) => typeof x === 'string' && x.trim());
  }
  return codes.map((c) => STAMP_FALLBACK[c]);
}

const matches = (wKey, claimKey) => typeof wKey === 'string' && typeof claimKey === 'string'
  && (claimKey === wKey || claimKey.startsWith(`${wKey}.`) || wKey.startsWith(`${claimKey}.`));

/**
 * Assigns each warning that has a result_key to the first claim (document order) whose resultKey is related.
 * Returns a Map from `${sectionId}:${claimIndex}` to warnings[]. Unplaced warnings appear only in the section.
 */
export function placeWarnings(sections, warns) {
  const placed = new Map();
  for (const w of warns) {
    if (!w.result_key) continue;
    let done = false;
    for (const s of sections) {
      for (let i = 0; i < s.claims.length && !done; i += 1) {
        if (matches(w.result_key, s.claims[i].resultKey)) {
          const k = `${s.id}:${i}`;
          placed.set(k, [...(placed.get(k) ?? []), w]);
          done = true;
        }
      }
      if (done) break;
    }
  }
  return placed;
}

/** Flags for codeItemsFor(). Booleans only, derived from the Result design (no arithmetic beyond comparisons). */
export function codeFlags(result) {
  const d = result?.design ?? {};
  const pv = Number(d.pv?.kwdc) > 0;
  const bess = Number(d.bess?.kw) > 0;
  const genset = Number(d.genset?.rated_kw) > 0;
  return { pv, bess, genset, islanding: bess || genset, export: Number(result?.annual?.export_kwh) > 0, offgrid: false };
}
