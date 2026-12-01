// Local display helpers for src/charts/ (owner: charts-dashboard-engineer).
// Display only: rounding happens here, never in the engine (ADR 0002 §0.4). Deterministic, no Intl/toLocaleString.
// proposal/format.js (proposal-export-engineer) is the shared formatter; these mirror its rules so the
// dashboard has no hard dependency on a parallel file.
import { LABELS } from '../content/ui.js';

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

export function group(n, dp = 0) {
  if (!isNum(n)) return LABELS.notApplicable;
  const s = Math.abs(n).toFixed(dp);
  const [i, f] = s.split('.');
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const out = f ? `${g}.${f}` : g;
  return n < 0 && Number(s) !== 0 ? `-${out}` : out;
}
export const usd = (n, dp = 0) => {
  if (!isNum(n)) return LABELS.notApplicable;
  const s = group(n, dp);
  return s.startsWith('-') ? `-$${s.slice(1)}` : `$${s}`;
};
export const usdPerKwh = (n) => (isNum(n) ? `$${n.toFixed(3)}/kWh` : LABELS.notApplicable);
export const pct = (fraction, dp = 1) => (isNum(fraction) ? `${group(fraction * 100, dp)}%` : LABELS.notApplicable);
export const kw = (n, dp = 0) => (isNum(n) ? `${group(n, dp)} kW` : LABELS.notApplicable);
export const kwh = (n, dp = 0) => (isNum(n) ? `${group(n, dp)} kWh` : LABELS.notApplicable);
export const years = (n) => (isNum(n) ? `${group(n, 1)} years` : LABELS.neverWithinHorizon);
export const irr = (n) => (isNum(n) ? pct(n, 1) : LABELS.notApplicable);
export const kgCo2e = (n) => (isNum(n) ? `${group(n, 0)} kg CO2e` : LABELS.notAvailable);
export const tonnes = (kg) => (isNum(kg) ? `${group(kg / 1000, 1)} t CO2e` : LABELS.notAvailable);

/** Axis geometry helpers (positions only, no engineering numbers). */
export function niceTicks(min, max, count = 5) {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.ceil(min / step - 1e-9) * step;
  const out = [];
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(Math.round(v / step) * step + 0);
  return out;
}
export function linear(d0, d1, r0, r1) {
  const span = d1 - d0 || 1;
  return (v) => r0 + ((v - d0) / span) * (r1 - r0);
}
export const tickLabel = (v) => (Math.abs(v) >= 1000 ? group(v, 0) : String(Math.round(v * 100) / 100));
export const finiteArray = (a, n) => Array.isArray(a) && (n == null || a.length === n) && a.every(isNum);
