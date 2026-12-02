// load.js: load ingestion, critical-load resolution and load statistics.
// Owner: load-resilience-analyst (Amara). Contract: app/docs/adr/0002-contracts.md §3.2.
// Sources: docs/03 §3.1 (load tiers) [S24 H], §3.2 (critical load), §3.6 (failure modes);
//          REQ-ENG-01, REQ-ENG-04, REQ-DAT-02, REQ-NEG-02, REQ-NEG-03.
// Pure and deterministic: no Date, no Math.random, no I/O. Never rounds.

import { EngineError } from './errors.js';
import { neutralizeFormula } from './ingest/csv.js';

export const HOURS_PER_YEAR = 8760;
export const CSV_MAX_BYTES = 10 * 1024 * 1024; // same value as schema.js (ADR §1.1); kept local to avoid a cycle
export const LOAD_MAX_KW = 100000; // ADR §1.2 hourly_kw ≤ 100000

// Cumulative hours at the start of each month, non-leap (index m-1 .. m bounds month m). Same values as time.js.
const MONTH_START_HOUR = Object.freeze([
  0, 744, 1416, 2160, 2880, 3624, 4344, 5088, 5832, 6552, 7296, 8016, 8760,
]);
const DAYS_IN_MONTH = Object.freeze([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);

const CRITICAL_MODES = Object.freeze(['percent', 'flat_kw', 'series']);

function engineError(code, path, message, details) {
  return new EngineError(code, path, message, details);
}

function w(code, severity, message, result_key) {
  const o = { code, severity, module: 'load', message };
  if (result_key) o.result_key = result_key;
  return o;
}

function ve(code, path, message, extra) {
  return { code, path, message, ...(extra || {}) };
}

// ---------------------------------------------------------------------------
// Load-data tier flag (docs/03 §3.1). Carried into labels by index.js.
// ---------------------------------------------------------------------------

export const LOAD_TIERS = Object.freeze({
  L1: { tier: 'L1', screening: false, label: 'Utility interval data (hourly, 12 months)' },
  L2: { tier: 'L2', screening: false, label: 'Building automation / submeter data' },
  synthetic: { tier: 'synthetic', screening: true, label: 'Synthetic sample load (screening estimate)' },
});

/** Tier flag. L3/L4 are rejected in v1 (REQ-NEG-02) so they throw. Returns a fresh plain object. */
export function describeLoadTier(tier) {
  const t = Object.prototype.hasOwnProperty.call(LOAD_TIERS, tier) ? LOAD_TIERS[tier] : null;
  if (!t) throw engineError('LOAD_TIER', 'site.load.tier', `Load tier "${tier}" is not supported in v1 (allowed: L1, L2, synthetic).`);
  return { ...t };
}

// ---------------------------------------------------------------------------
// CSV parsing
// ---------------------------------------------------------------------------

// Echoed raw cell text: control chars stripped, formula triggers neutralised, capped at 40 chars (Zed F8).
const safe = (x) => neutralizeFormula(x);

const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** Hour index within the year for (month, day, hour), or -1 if the calendar date is invalid. */
function hourOfYear(y, m, d, hh, leap) {
  if (m < 1 || m > 12 || d < 1 || hh > 23) return -1;
  const dim = DAYS_IN_MONTH[m - 1] + (m === 2 && leap ? 1 : 0);
  if (d > dim) return -1;
  let doy = d - 1;
  for (let i = 0; i < m - 1; i++) doy += DAYS_IN_MONTH[i] + (i === 1 && leap ? 1 : 0);
  return doy * 24 + hh;
}

/**
 * Parse an hourly load CSV. See ADR §3.2. Hourly rows only: sub-hourly files must be averaged to hourly first
 * (row-count error otherwise). A leap-year file (8,784 rows) has Feb 29 dropped with an info warning.
 * @returns {{ok:true, year:number, site_kw:Float64Array, critical_kw:Float64Array|null, rows:number, dropped_feb29:boolean, warnings:object[]}
 *          |{ok:false, errors:object[]}}
 */
export function parseLoadCsv(text, { byte_length } = {}) {
  const bytes = byte_length !== undefined ? byte_length : (typeof text === 'string' ? text.length : 0);
  if (bytes > CSV_MAX_BYTES) {
    return {
      ok: false,
      errors: [ve('CSV_TOO_LARGE', 'site.load.hourly_kw', `The CSV is ${bytes} bytes; the limit is ${CSV_MAX_BYTES} bytes (10 MB).`, { bound: { min: 0, max: CSV_MAX_BYTES }, value: bytes })],
    };
  }
  if (typeof text !== 'string') {
    return { ok: false, errors: [ve('TYPE', 'site.load.hourly_kw', 'The CSV must be provided as text.')] };
  }

  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = src.split(/\r\n|\n|\r/);
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  if (lines.length === 0) {
    return { ok: false, errors: [ve('CSV_ROW_COUNT', 'site.load.hourly_kw', 'The CSV is empty; expected a header and 8,760 hourly rows.', { value: 0 })] };
  }

  const header = lines[0].split(',').map((s) => s.trim().toLowerCase());
  const iTs = header.indexOf('timestamp_lst');
  const iSite = header.indexOf('site_kw');
  const iCrit = header.indexOf('critical_kw');
  if (iTs < 0 || iSite < 0) {
    return {
      ok: false,
      errors: [ve('REQUIRED', 'site.load.hourly_kw', 'The CSV header must contain timestamp_lst and site_kw (critical_kw is optional).', { line: 1 })],
    };
  }

  const nRows = lines.length - 1;
  if (nRows !== HOURS_PER_YEAR && nRows !== HOURS_PER_YEAR + 24) {
    return {
      ok: false,
      errors: [ve('CSV_ROW_COUNT', 'site.load.hourly_kw',
        `The CSV has ${nRows} data rows; expected 8,760 hourly rows (or 8,784 for a leap year, Feb 29 is dropped). Average sub-hourly data to hourly first.`,
        { value: nRows, bound: { min: HOURS_PER_YEAR, max: HOURS_PER_YEAR + 24 } })],
    };
  }

  const leap = nRows === HOURS_PER_YEAR + 24;
  const site = new Float64Array(HOURS_PER_YEAR);
  const crit = iCrit >= 0 ? new Float64Array(HOURS_PER_YEAR) : null;
  let year = null;
  let out = 0;

  for (let r = 0; r < nRows; r++) {
    const line = r + 2; // 1-based file line
    const row = r + 1; // 1-based data row
    const cells = lines[r + 1].split(',');
    const ts = (cells[iTs] === undefined ? '' : cells[iTs]).trim();
    const m = TS_RE.exec(ts);
    if (!m) {
      return { ok: false, errors: [ve('CSV_TIMESTAMP', 'site.load.hourly_kw', `Row ${row} (line ${line}): timestamp "${safe(ts)}" is not YYYY-MM-DD HH:MM.`, { row, line })] };
    }
    const y = Number(m[1]);
    if (year === null) {
      year = y;
      if (leap && !isLeapYear(y)) {
        return { ok: false, errors: [ve('CSV_ROW_COUNT', 'site.load.hourly_kw', `The CSV has 8,784 rows but ${y} is not a leap year.`, { row, line, value: nRows })] };
      }
      if (!leap && isLeapYear(y)) {
        return { ok: false, errors: [ve('CSV_ROW_COUNT', 'site.load.hourly_kw', `${y} is a leap year but the CSV has ${nRows} rows; expected 8,784.`, { row, line, value: nRows })] };
      }
    }
    const idx = hourOfYear(y, Number(m[2]), Number(m[3]), Number(m[4]), leap);
    if (y !== year || idx !== r || Number(m[5]) !== 0) {
      return {
        ok: false,
        errors: [ve('CSV_GAP', 'site.load.hourly_kw',
          `Row ${row} (line ${line}): timestamp "${safe(ts)}" is not the expected next hour (rows must be consecutive, hourly, on the hour, local standard time).`, { row, line })],
      };
    }

    const sRaw = (cells[iSite] === undefined ? '' : cells[iSite]).trim();
    if (!NUM_RE.test(sRaw)) {
      return { ok: false, errors: [ve('CSV_NON_NUMERIC', 'site.load.hourly_kw', `Row ${row} (line ${line}): site_kw "${safe(sRaw)}" is not a number.`, { row, line, value: safe(sRaw) })] };
    }
    const sv = Number(sRaw);
    if (sv < 0) {
      return { ok: false, errors: [ve('CSV_NEGATIVE', 'site.load.hourly_kw', `Row ${row} (line ${line}): site_kw ${sv} is negative.`, { row, line, value: sv })] };
    }
    if (sv > LOAD_MAX_KW) {
      return { ok: false, errors: [ve('OUT_OF_RANGE', 'site.load.hourly_kw', `Row ${row} (line ${line}): site_kw ${sv} exceeds ${LOAD_MAX_KW} kW.`, { row, line, value: sv, bound: { min: 0, max: LOAD_MAX_KW } })] };
    }
    let cv = 0;
    if (crit) {
      const cRaw = (cells[iCrit] === undefined ? '' : cells[iCrit]).trim();
      if (!NUM_RE.test(cRaw)) {
        return { ok: false, errors: [ve('CSV_NON_NUMERIC', 'site.critical.hourly_kw', `Row ${row} (line ${line}): critical_kw "${safe(cRaw)}" is not a number.`, { row, line, value: safe(cRaw) })] };
      }
      cv = Number(cRaw);
      if (cv < 0) {
        return { ok: false, errors: [ve('CSV_NEGATIVE', 'site.critical.hourly_kw', `Row ${row} (line ${line}): critical_kw ${cv} is negative.`, { row, line, value: cv })] };
      }
      if (cv > LOAD_MAX_KW) {
        return { ok: false, errors: [ve('OUT_OF_RANGE', 'site.critical.hourly_kw', `Row ${row} (line ${line}): critical_kw ${cv} exceeds ${LOAD_MAX_KW} kW.`, { row, line, value: cv, bound: { min: 0, max: LOAD_MAX_KW } })] };
      }
    }

    // Feb 29 (leap files): rows 1416..1439 in the file; dropped.
    if (leap && r >= MONTH_START_HOUR[2] && r < MONTH_START_HOUR[2] + 24) continue;
    site[out] = sv;
    if (crit) crit[out] = cv;
    out++;
  }

  const warnings = [];
  if (leap) {
    warnings.push(w('FEB29_DROPPED', 'info', 'Leap-year file: the 24 hours of Feb 29 were dropped to give 8,760 hours.'));
  }
  return { ok: true, year, site_kw: site, critical_kw: crit, rows: HOURS_PER_YEAR, dropped_feb29: leap, warnings };
}

// ---------------------------------------------------------------------------
// Critical load (docs/03 §3.2, REQ-ENG-04)
// ---------------------------------------------------------------------------

function unwrap(x) {
  return x !== null && typeof x === 'object' && 'value' in x ? x.value : x;
}

function checkLen(a, name) {
  if (a === null || a === undefined || typeof a.length !== 'number' || a.length !== HOURS_PER_YEAR) {
    throw engineError('LENGTH', name, `${name} must have exactly ${HOURS_PER_YEAR} values.`, { got: a && a.length });
  }
}

/**
 * Resolve the critical load series by mode and clip it to the site load (REQ-ENG-04 AC3).
 * Never falls back to the full load: a missing/invalid mode throws CRITICAL_LOAD_REQUIRED (REQ-ENG-04 AC2).
 */
export function resolveCriticalLoad({ site_kw, mode, percent, flat_kw, hourly_kw }) {
  checkLen(site_kw, 'site_kw');
  if (!CRITICAL_MODES.includes(mode)) {
    throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.mode', 'A critical-load definition (percent, flat_kw or series) is required for resilience analysis.');
  }
  const crit = new Float64Array(HOURS_PER_YEAR);
  if (mode === 'percent') {
    const p = unwrap(percent);
    if (typeof p !== 'number' || !(p > 0 && p <= 1)) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.percent', 'Critical-load percent must be a fraction in (0, 1].', { value: p });
    }
    for (let h = 0; h < HOURS_PER_YEAR; h++) crit[h] = site_kw[h] * p;
  } else if (mode === 'flat_kw') {
    if (typeof flat_kw !== 'number' || !(flat_kw >= 0) || !Number.isFinite(flat_kw)) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.flat_kw', 'Critical-load flat kW must be a non-negative number.', { value: flat_kw });
    }
    crit.fill(flat_kw);
  } else {
    if (hourly_kw === null || hourly_kw === undefined) {
      throw engineError('CRITICAL_LOAD_REQUIRED', 'site.critical.hourly_kw', 'Critical-load series mode requires an 8,760-value series.');
    }
    checkLen(hourly_kw, 'critical.hourly_kw');
    for (let h = 0; h < HOURS_PER_YEAR; h++) crit[h] = hourly_kw[h];
  }

  let clipped = 0;
  for (let h = 0; h < HOURS_PER_YEAR; h++) {
    if (crit[h] > site_kw[h]) {
      crit[h] = site_kw[h];
      clipped++;
    }
  }
  const warnings = [];
  if (clipped > 0) {
    warnings.push(w('CRITICAL_CLIPPED', 'warn', `Critical load exceeded the site load in ${clipped} hour(s) and was clipped to the site load.`, 'annual.critical_kwh'));
  }
  return { critical_kw: crit, clipped_hours: clipped, warnings };
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

/**
 * Load statistics. Contract fields: annual_kwh, peak_kw, peak_hour (first maximum), average_kw, min_kw.
 * Extras (additive): load_factor = average/peak (0 when peak = 0), monthly_peak_kw[12], monthly_peak_hour[12], monthly_kwh[12].
 */
export function loadStats(kw) {
  checkLen(kw, 'load');
  let sum = 0;
  let peak = -Infinity;
  let peakHour = 0;
  let min = Infinity;
  const monthlyPeak = new Array(12).fill(0);
  const monthlyPeakHour = new Array(12).fill(0);
  const monthlyKwh = new Array(12).fill(0);
  for (let m = 0; m < 12; m++) {
    let mp = -Infinity;
    let mh = MONTH_START_HOUR[m];
    let ms = 0;
    for (let h = MONTH_START_HOUR[m]; h < MONTH_START_HOUR[m + 1]; h++) {
      const v = kw[h];
      ms += v;
      if (v > mp) { mp = v; mh = h; }
      if (v < min) min = v;
    }
    monthlyPeak[m] = mp;
    monthlyPeakHour[m] = mh;
    monthlyKwh[m] = ms;
    sum += ms;
    if (mp > peak) { peak = mp; peakHour = mh; }
  }
  const average = sum / HOURS_PER_YEAR;
  return {
    annual_kwh: sum,
    peak_kw: peak,
    peak_hour: peakHour,
    average_kw: average,
    min_kw: min,
    load_factor: peak > 0 ? average / peak : 0,
    monthly_peak_kw: monthlyPeak,
    monthly_peak_hour: monthlyPeakHour,
    monthly_kwh: monthlyKwh,
  };
}

/**
 * Convenience bundle for index.js: statistics for site and critical load plus the tier flag.
 * `tier` ∈ 'L1'|'L2'|'synthetic'.
 */
export function summarizeLoad({ site_kw, critical_kw, tier }) {
  return {
    tier: describeLoadTier(tier),
    site: loadStats(site_kw),
    critical: loadStats(critical_kw),
    critical_fraction_of_energy: (() => {
      const s = loadStats(site_kw).annual_kwh;
      return s > 0 ? loadStats(critical_kw).annual_kwh / s : 0;
    })(),
  };
}
