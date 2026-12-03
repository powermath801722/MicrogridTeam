// Display formatting shared by copy, proposal and charts (owner: proposal-export-engineer). ADR 0002 section 6.
// Deterministic: hand-rolled en-US grouping, no Intl, no Date. Rounding happens only here and in pricing.js.
// Input units: formatUsd = whole dollars; formatPct = FRACTION (0.12 -> "12%"); formatTonnes = KILOGRAMS (kg -> t);
// formatKw = kW; formatKwh = kWh; formatYears = years. null/undefined/NaN/non-finite -> "n/a".
export const NA = 'n/a';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Round half away from zero to `decimals` places, avoiding binary-float drift (e.g. 1.005). */
export function roundTo(x, decimals = 0) {
  const scaled = Number(`${Math.abs(x)}e${decimals}`);
  const r = Math.round(Number.isFinite(scaled) ? scaled : Math.abs(x) * 10 ** decimals);
  return (x < 0 ? -1 : 1) * Number(`${r}e-${decimals}`);
}

function group(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

/** en-US number: grouping, fixed `decimals`, optional trailing-zero trim. */
export function fmtNumber(x, decimals = 0, trim = false) {
  const r = roundTo(x, decimals);
  const neg = r < 0;
  const parts = Math.abs(r).toFixed(decimals).split('.');
  let frac = parts[1];
  if (frac && trim) frac = frac.replace(/0+$/, '');
  return (neg ? '-' : '') + group(parts[0]) + (frac ? `.${frac}` : '');
}

export function formatUsd(v) {
  if (!isNum(v)) return NA;
  const s = fmtNumber(v, 0);
  return s.startsWith('-') ? `-$${s.slice(1)}` : `$${s}`;
}

export function formatPct(v) {
  if (!isNum(v)) return NA;
  return `${fmtNumber(roundTo(v, 3) * 100, 1, true)}%`;
}

export function formatYears(v) {
  if (!isNum(v)) return NA;
  const s = fmtNumber(v, 1, true);
  return `${s} ${s === '1' ? 'year' : 'years'}`;
}

/** Input KILOGRAMS of CO2e; output tonnes (1 t = 1,000 kg), one decimal. */
export function formatTonnes(kg) {
  if (!isNum(kg)) return NA;
  return `${fmtNumber(kg / 1000, 1, true)} t`;
}

export function formatKw(v) {
  if (!isNum(v)) return NA;
  return `${fmtNumber(v, Math.abs(v) >= 1000 ? 0 : 1, true)} kW`;
}

export function formatKwh(v) {
  if (!isNum(v)) return NA;
  return `${fmtNumber(v, Math.abs(v) >= 1000 ? 0 : 1, true)} kWh`;
}

/** Resolve a dotted path ("a.b.2.c"; numeric segments index arrays). Missing path -> undefined. */
export function resolveResultKey(result, path) {
  if (result == null || typeof path !== 'string' || path === '') return undefined;
  let cur = result;
  for (const seg of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

/** Assumption value at full precision (no significant-figure rounding): 0.000035 -> "0.000035", 1234567 -> "1,234,567". */
export function formatAssumptionValue(v) {
  if (!isNum(v)) return NA;
  if (Number.isInteger(v)) return fmtNumber(v, 0);
  let s = String(Number(v.toPrecision(12)));
  if (/e/i.test(s)) s = v.toFixed(20).replace(/0+$/, '');
  const neg = s.startsWith('-');
  const [i, f] = s.replace('-', '').split('.');
  return `${neg ? '-' : ''}${group(i)}${f ? `.${f}` : ''}`;
}
