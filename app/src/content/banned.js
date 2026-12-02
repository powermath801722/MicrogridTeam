// Banned-claim vocabulary and scanner (owner: proposal-copywriter).
// REQ-ECO-08, REQ-PRO-04 AC2, docs/09 §9.3. No allow-list is used: our own copy avoids these words entirely,
// including inside "we do not claim" sentences, so any hit is a defect.

export const BANNED_PHRASES = Object.freeze([
  'guarantee', // also catches guaranteed / guarantees
  'carbon neutral',
  'carbon-neutral',
  'zero emissions',
  'zero-emissions',
  'net zero',
  'net-zero',
  'risk-free',
  'risk free',
]);

/** Returns the banned phrases found in text (case-insensitive, whitespace-normalised). */
export function scanBanned(text) {
  const t = String(text).toLowerCase().replace(/\s+/g, ' ');
  return BANNED_PHRASES.filter((p) => t.includes(p));
}
