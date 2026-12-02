// Proposal pricing rules (owner: proposal-export-engineer). Pure and deterministic. REQ-PRO-02, REQ-PRO-03; ADR 0002 section 6.
// This is the ONLY arithmetic the proposal does: price = engine cost x (1 + markup), then display rounding.
// Engine cost lines are never altered; the ITC is never netted into the price (see incentiveLine).
export const MARKUP_DEFAULT = 0.15; // fraction; source: user (assumption A-1, business owner to confirm)
export const MARKUP_MIN = 0;
export const MARKUP_MAX = 0.4;
export const CONTINGENCY_DEFAULT = 0; // explicit input, no hidden contingency
export const CONTINGENCY_MIN = 0;
export const CONTINGENCY_MAX = 0.3;
export const SMALL_LINE_LIMIT_USD = 10000; // lines priced below this round to $10, others to $100
const EPS = 1e-9;

/** Round half-up (away from zero for negatives) to a multiple of `step`; tolerant of float error (114999.99999999999 -> 115000). */
export function roundHalfUp(x, step) {
  if (!Number.isFinite(x) || !(step > 0)) return NaN;
  const q = Math.abs(x) / step;
  const r = Math.floor(q + 0.5 + EPS) * step;
  return x < 0 ? -r : r;
}

/** Display step for a price: $10 under $10,000, otherwise $100 (REQ-PRO-03). */
export const stepFor = (priceUsd) => (Math.abs(priceUsd) < SMALL_LINE_LIMIT_USD ? 10 : 100);

function validateFraction(v, lo, hi, name) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) return { ok: false, value: null, error: `${name} must be a number.` };
  if (n < lo - EPS || n > hi + EPS) return { ok: false, value: null, error: `${name} must be between ${lo * 100}% and ${hi * 100}%.` };
  return { ok: true, value: n, error: null };
}
/** markup is a FRACTION (0.15 = 15%). Rejects < 0 and > 0.40 (REQ-PRO-02 AC2). */
export const validateMarkup = (m) => validateFraction(m, MARKUP_MIN, MARKUP_MAX, 'Markup');
export const validateContingency = (c) => validateFraction(c, CONTINGENCY_MIN, CONTINGENCY_MAX, 'Contingency');

/**
 * Basis of a cost line, from CapexLine.source / benchmark_year: 'S##' benchmark, 'quote', or 'user'. Never absent:
 * an unrecognised or missing source is reported as 'unsourced' so the page can flag it rather than hide it.
 */
export function priceBasis(line) {
  const src = line?.source;
  if (src === 'quote') return { kind: 'quote', label: 'Quote', source: 'quote' };
  if (src === 'user') return { kind: 'user', label: 'User assumption', source: 'user' };
  if (typeof src === 'string' && /^S\d\d$/.test(src)) {
    const yr = Number.isFinite(line.benchmark_year) ? `, ${line.benchmark_year} benchmark` : ', benchmark';
    return { kind: 'benchmark', label: `Benchmark [${src}]${yr}`, source: src };
  }
  return { kind: 'unsourced', label: 'Basis not stated', source: null };
}

/**
 * priceLines(capex_lines, markup, { contingency }) -> { lines, total_display_usd, markup, contingency, cost_total_usd }
 * Each line: { id, label, source, basis, cost_usd, price_usd (unrounded), price_display_usd (rounded), step }.
 * Contingency, when > 0, is its own explicit line: contingency x sum of engine costs, source 'user'; markup applies to it too.
 * total_display_usd is the exact sum of the rounded lines (REQ-PRO-03 AC2). Throws RangeError on out-of-bounds inputs.
 */
export function priceLines(capexLines, markup = MARKUP_DEFAULT, { contingency = CONTINGENCY_DEFAULT } = {}) {
  const m = validateMarkup(markup);
  if (!m.ok) throw new RangeError(m.error);
  const c = validateContingency(contingency);
  if (!c.ok) throw new RangeError(c.error);
  const src = Array.isArray(capexLines) ? capexLines : [];
  const costTotal = src.reduce((s, l) => s + (Number.isFinite(l?.cost_usd) ? l.cost_usd : 0), 0);
  const base = src.map((l) => ({ id: l.id, label: l.label, source: l.source ?? null, basis: priceBasis(l), benchmark_year: Number.isFinite(l.benchmark_year) ? l.benchmark_year : null, cost_usd: Number.isFinite(l.cost_usd) ? l.cost_usd : 0 }));
  if (c.value > 0) {
    base.push({ id: 'contingency', label: `Contingency (${c.value * 100}% of cost lines)`, source: 'user', basis: priceBasis({ source: 'user' }), cost_usd: c.value * costTotal });
  }
  const lines = base.map((l) => {
    const price = l.cost_usd * (1 + m.value);
    const step = stepFor(price);
    return { ...l, price_usd: price, step, price_display_usd: roundHalfUp(price, step) };
  });
  return {
    lines,
    total_display_usd: lines.reduce((s, l) => s + l.price_display_usd, 0),
    markup: m.value,
    contingency: c.value,
    cost_total_usd: costTotal,
  };
}

/**
 * The ITC line, shown BELOW the price and never netted into it. Amount is the engine value, unchanged.
 */
export function incentiveLine(result) {
  const amount = result?.finance?.itc?.total_usd;
  return {
    id: 'itc',
    label: 'Estimated federal tax credit (ITC), subject to eligibility; not deducted from the price above',
    amount_usd: Number.isFinite(amount) ? amount : null,
  };
}
