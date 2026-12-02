// ingest/index.js: interval-data CSV parser and validator.
// Owner: data-schema-engineer (Sam). Skill: load-data-ingestion. Requirements: REQ-DAT-02, REQ-SEC-03, REQ-NEG-02, REQ-NEG-03.
// Contract: ADR 0002 section 3.13 and ADR 0004 (strict parseIntervalCsv reply shape) and section 0.1 (8,760 h, local standard time, hour-beginning).
//
// What it does
//   * Header (case-insensitive): a timestamp column (timestamp_lst, timestamp, datetime, time, date), one site column
//     (site_kw, site_kwh, load_kw, demand_kw, kw, kwh ...) and an optional critical_kw / critical_kwh column.
//   * Hourly, 30-minute and 15-minute data; kW (average power) and kWh (energy per interval) columns.
//     Every sub-interval is converted to kW and the hour is the mean, so kW and kWh/h are equal (ADR 0.1).
//   * Leap-year Feb 29 is dropped with a warning; weekdays after Feb 28 are then shifted by one day against the real calendar.
//   * DST (only when the header is not timestamp_lst): a 02:00 to 03:00 spring-forward gap and a repeated hour in autumn
//     are recognised and converted to local standard time. Anywhere else a gap or duplicate is a data problem.
//   * Missing hours: STRICT by default (max_gap_fraction 0: any gap fails, D2). Opt in to leniency with max_gap_fraction 0.02: at most that share of the year and runs of at most max_gap_hours (6 h) are filled by linear
//     interpolation with a warning. More is a hard failure (CSV_GAP / CSV_ROW_COUNT). Missing VALUES in a present row are
//     always hard failures (CSV_NON_NUMERIC). NaN, negative and non-numeric cells are hard failures, never coerced.
//   * Bounds (REQ-SEC-03): 10 MB file, 35,136 data rows (366 days of 15-min data), 0 <= kW <= 100,000.
//   * Security: a cell is data. Nothing is evaluated; formula triggers (= + - @) in a numeric cell simply fail number parsing.
//     Echoed cell text is sanitised with neutralizeFormula().
// Pure and deterministic: no Date, no clock, no randomness, no I/O.

import { vErr, warn } from '../errors.js';
import { CSV_MAX_BYTES, HOURS_PER_YEAR, BOUNDS } from '../schema.js';
import { detectDelimiter, tokenize, utf8Length, neutralizeFormula, FORMULA_TRIGGER } from './csv.js';

export { neutralizeFormula } from './csv.js';

export const CSV_MAX_ROWS = 366 * 96; // 35,136 data rows: a leap year of 15-minute data
export const DEFAULT_MAX_GAP_FRACTION = 0; // D2: STRICT by default (REQ-DAT-02): any missing hour is a hard failure with a row number
export const LENIENT_MAX_GAP_FRACTION = 0.02; // opt-in (max_gap_fraction: LENIENT_MAX_GAP_FRACTION): up to 2 % filled by interpolation, warned
export const DEFAULT_MAX_GAP_HOURS = 6; // longest run of missing hours that may be interpolated (assumption, documented)
const SUPPORTED_INTERVALS = [15, 30, 60];
const MODULE = 'ingest';

const P_SITE = 'site.load.hourly_kw';
const P_CRIT = 'site.critical.hourly_kw';
const LOAD_MAX = BOUNDS['site.load.hourly_kw'].max;

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const TS_ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const TS_US = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp][Mm]))?$/;

const TS_HEADERS = /^(timestamp_lst|timestamp_local|timestamp|datetime|date_time|time|date)$/;
const SITE_HEADER = /^(?:(?:site|load|demand|usage|consumption|energy|power|total|value)_)?(kw|kwh)$/;
const CRIT_HEADER = /^critical_(kw|kwh)$/;

// ---------------------------------------------------------------------------
// Integer calendar arithmetic (no Date). Days since 1970-01-01 (Howard Hinnant's civil algorithm).
// ---------------------------------------------------------------------------
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dim = (y, m) => (m === 2 ? (isLeap(y) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]);
const weekdayOfDays = (days) => (((4 + days) % 7) + 7) % 7; // 0 = Sunday (1970-01-01 was a Thursday)

function parseTimestamp(raw) {
  const s = raw.trim();
  let y; let mo; let d; let h; let mi; let sec;
  let m = TS_ISO.exec(s);
  if (m) {
    y = +m[1]; mo = +m[2]; d = +m[3]; h = +m[4]; mi = +m[5]; sec = m[6] ? +m[6] : 0;
  } else {
    m = TS_US.exec(s);
    if (!m) return null;
    mo = +m[1]; d = +m[2]; y = +m[3]; h = +m[4]; mi = +m[5]; sec = m[6] ? +m[6] : 0;
    if (m[7]) {
      const pm = m[7].toLowerCase() === 'pm';
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (pm ? 12 : 0);
    }
  }
  if (mo < 1 || mo > 12 || d < 1 || d > dim(y, mo) || h > 23 || mi > 59 || sec > 59 || y < 1990 || y > 2100) return null;
  return { y, mo, d, h, mi, sec };
}

const pct1 = (x) => String(Math.round(x * 1000) / 10); // percent with one decimal, no toFixed in the engine (ADR 0002 0.4)

function safe(raw) {
  return neutralizeFormula(raw);
}

function fail(errors, extra) {
  return { ok: false, errors, ...(extra || {}) };
}

function rowErr(code, path, message, row, line, value) {
  const extra = { row, line };
  if (value !== undefined) extra.value = value;
  return fail([vErr(code, path, message, extra)]);
}

/**
 * Parse and validate an interval-data CSV into exactly 8,760 hourly kW values.
 * @param {string} text
 * @param {{ byte_length?: number, time_basis?: 'auto'|'lst'|'local', timestamp_convention?: 'begin'|'end',
 *           max_gap_fraction?: number, max_gap_hours?: number }} [opts]
 * @returns ok:true -> { ok, year, calendar_year, site_kw: Float64Array(8760), critical_kw: Float64Array(8760)|null, rows: 8760,
 *            dropped_feb29, warnings, interval_minutes, input_rows, time_basis, site_unit, critical_unit, filled_hours,
 *            dst: {spring_forward_row, fall_back_row}|null, suggested_tier: 'L1' }
 *          ok:false -> { ok:false, errors:[ValidationError] }  (per-row errors report the first failing row only;
 *            row = 1-based DATA row (header excluded), line = 1-based file line)
 */
export function parseIntervalCsv(text, opts = {}) {
  const {
    byte_length, time_basis: tbOpt = 'auto', timestamp_convention = 'begin',
    max_gap_fraction = DEFAULT_MAX_GAP_FRACTION, max_gap_hours = DEFAULT_MAX_GAP_HOURS,
  } = opts;
  const warnings = [];

  if (typeof text !== 'string') {
    return fail([vErr('TYPE', P_SITE, 'The CSV content must be text.')]);
  }
  // 1. size bound BEFORE any parsing (REQ-DAT-02 AC3, REQ-SEC-03)
  const bytes = Number.isFinite(byte_length) ? byte_length : utf8Length(text);
  if (bytes > CSV_MAX_BYTES) {
    return fail([vErr('CSV_TOO_LARGE', P_SITE, `The file is ${bytes} bytes; the limit is ${CSV_MAX_BYTES} bytes (10 MB). It was rejected before parsing.`, { bound: { min: 0, max: CSV_MAX_BYTES }, value: bytes })]);
  }
  if (text.trim() === '') return fail([vErr('CSV_EMPTY', P_SITE, 'The CSV file is empty.')]);

  // 2. tokenise (aborts as soon as the row bound is exceeded)
  const delimiter = detectDelimiter(text);
  const tok = tokenize(text, delimiter, CSV_MAX_ROWS + 1);
  if (tok.unterminated) return fail([vErr('CSV_PARSE', P_SITE, 'The CSV has an unterminated quoted field.')]);
  if (tok.tooMany) {
    return fail([vErr('CSV_TOO_MANY_ROWS', P_SITE, `The CSV has more than ${CSV_MAX_ROWS} data rows (366 days of 15-minute data); it is rejected.`, { bound: { min: 1, max: CSV_MAX_ROWS } })]);
  }
  if (tok.rows.length < 2) return fail([vErr('CSV_EMPTY', P_SITE, 'The CSV needs a header row and at least one data row.')]);

  // 3. header
  const header = tok.rows[0];
  const names = header.cells.map((c) => c.trim().toLowerCase());
  const tsCols = names.map((n, i) => (TS_HEADERS.test(n) ? i : -1)).filter((i) => i >= 0);
  const siteCols = names.map((n, i) => (SITE_HEADER.test(n) ? i : -1)).filter((i) => i >= 0);
  const critCols = names.map((n, i) => (CRIT_HEADER.test(n) ? i : -1)).filter((i) => i >= 0);
  if (tsCols.length !== 1) {
    return fail([vErr('CSV_COLUMNS', P_SITE, 'The header must contain exactly one timestamp column named timestamp_lst (or timestamp, datetime, time, date).', { line: header.line })]);
  }
  if (siteCols.length !== 1) {
    return fail([vErr('CSV_COLUMNS', P_SITE, 'The header must contain exactly one site load column named site_kw or site_kwh (also load_kw, demand_kw, kw, kwh, ...).', { line: header.line })]);
  }
  if (critCols.length > 1) {
    return fail([vErr('CSV_COLUMNS', P_CRIT, 'The header has more than one critical load column.', { line: header.line })]);
  }
  const cTs = tsCols[0];
  const cSite = siteCols[0];
  const cCrit = critCols.length ? critCols[0] : -1;
  const siteUnit = SITE_HEADER.exec(names[cSite])[1] === 'kwh' ? 'kWh' : 'kW';
  const critUnit = cCrit >= 0 ? (CRIT_HEADER.exec(names[cCrit])[1] === 'kwh' ? 'kWh' : 'kW') : null;
  const timeBasis = tbOpt === 'auto' ? (names[cTs] === 'timestamp_lst' ? 'lst' : 'local') : tbOpt;
  if (!['lst', 'local'].includes(timeBasis)) return fail([vErr('TYPE', P_SITE, 'time_basis must be "auto", "lst" or "local".')]);

  const data = tok.rows.slice(1);
  const nData = data.length;
  const need = Math.max(cTs, cSite, cCrit) + 1;

  // 4. pass 1: per-row validation (first failing row only), timestamps and values
  const clock = new Float64Array(nData); // minutes since Jan 1 00:00 of year Y, clock time, after begin/end convention
  const vSite = new Float64Array(nData); // kW
  const vCrit = cCrit >= 0 ? new Float64Array(nData) : null;
  let Y = 0;
  let janFirstDays = 0;
  let intervalGuess = 0; // from the first two rows, only for kWh conversion before the interval is known: use the mode later

  const cells = [];
  for (let r = 0; r < nData; r += 1) {
    const row = r + 1;
    const rec = data[r];
    if (rec.cells.length < need) {
      return rowErr('CSV_ROW_SHAPE', P_SITE, `Row ${row} (line ${rec.line}) has ${rec.cells.length} columns; ${need} are needed to read the header columns.`, row, rec.line);
    }
    const ts = parseTimestamp(rec.cells[cTs]);
    if (!ts) {
      return rowErr('CSV_TIMESTAMP', P_SITE, `Row ${row} (line ${rec.line}): timestamp ${JSON.stringify(safe(rec.cells[cTs]))} is not YYYY-MM-DD HH:MM (or M/D/YYYY H:MM) in local time without a UTC offset.`, row, rec.line, safe(rec.cells[cTs]));
    }
    if (ts.sec !== 0) {
      return rowErr('CSV_TIMESTAMP', P_SITE, `Row ${row} (line ${rec.line}): timestamps must fall on whole minutes (got seconds).`, row, rec.line, safe(rec.cells[cTs]));
    }
    if (r === 0) {
      Y = ts.y;
      janFirstDays = daysFromCivil(Y, 1, 1);
    }
    const days = daysFromCivil(ts.y, ts.mo, ts.d);
    clock[r] = (days - janFirstDays) * 1440 + ts.h * 60 + ts.mi;
    if (ts.y !== Y && !(timestamp_convention === 'end' && ts.y === Y + 1 && ts.mo === 1 && ts.d === 1 && ts.h === 0 && ts.mi === 0)) {
      return rowErr('CSV_YEAR', P_SITE, `Row ${row} (line ${rec.line}): the data must cover one calendar year (${Y}); this row is in ${ts.y}.`, row, rec.line);
    }
    // values
    for (const [col, arr, path, unit] of [[cSite, vSite, P_SITE, siteUnit], [cCrit, vCrit, P_CRIT, critUnit]]) {
      if (col < 0) continue;
      const raw = rec.cells[col].trim();
      const colName = names[col];
      if (raw === '') {
        return rowErr('CSV_NON_NUMERIC', path, `Row ${row} (line ${rec.line}): column ${colName} is empty. Missing values are never filled in; fix or remove the row.`, row, rec.line);
      }
      if (!NUMBER.test(raw)) {
        const formula = FORMULA_TRIGGER.test(rec.cells[col]) ? ' It starts with a formula character; formulas are never evaluated, the cell is treated as text.' : '';
        return rowErr('CSV_NON_NUMERIC', path, `Row ${row} (line ${rec.line}): column ${colName} value ${JSON.stringify(safe(raw))} is not a plain number (NaN, Infinity, units and text are rejected).${formula}`, row, rec.line, safe(raw));
      }
      const x = Number(raw);
      if (!Number.isFinite(x)) {
        return rowErr('CSV_NON_NUMERIC', path, `Row ${row} (line ${rec.line}): column ${colName} value is not finite.`, row, rec.line, safe(raw));
      }
      if (x < 0) {
        return rowErr('CSV_NEGATIVE', path, `Row ${row} (line ${rec.line}): column ${colName} value ${x} is negative; loads must be 0 or more.`, row, rec.line, x);
      }
      arr[r] = x; // unit conversion once the interval is known
      void unit;
    }
    cells.length = 0;
  }
  void intervalGuess;

  // 5. apply timestamp convention, then detect the interval (mode of positive clock differences)
  let intervalMin = 0;
  {
    const counts = new Map();
    for (let r = 1; r < nData; r += 1) {
      const d = clock[r] - clock[r - 1];
      if (d > 0) counts.set(d, (counts.get(d) || 0) + 1);
    }
    let bestN = 0;
    // iterate in sorted key order so ties are deterministic
    for (const k of [...counts.keys()].sort((a, b) => a - b)) {
      if (counts.get(k) > bestN) { bestN = counts.get(k); intervalMin = k; }
    }
  }
  if (!SUPPORTED_INTERVALS.includes(intervalMin)) {
    return fail([vErr('CSV_INTERVAL', P_SITE, `The data interval was detected as ${intervalMin || 'unknown'} minutes; only 15, 30 and 60 minutes are supported.`, { value: intervalMin })]);
  }
  const shift = timestamp_convention === 'end' ? intervalMin : 0;
  const perHour = 60 / intervalMin;
  const kwhFactor = perHour; // kWh per interval -> average kW
  for (let r = 0; r < nData; r += 1) {
    clock[r] -= shift;
    if (siteUnit === 'kWh') vSite[r] *= kwhFactor;
    if (vCrit && critUnit === 'kWh') vCrit[r] *= kwhFactor;
    if (vSite[r] > LOAD_MAX || (vCrit && vCrit[r] > LOAD_MAX)) {
      const v = Math.max(vSite[r], vCrit ? vCrit[r] : 0);
      return rowErr('OUT_OF_RANGE', vSite[r] > LOAD_MAX ? P_SITE : P_CRIT, `Row ${r + 1} (line ${data[r].line}): the load ${v} kW (after converting to average kW) exceeds the limit of ${LOAD_MAX} kW.`, r + 1, data[r].line, v);
    }
  }
  if (clock[0] < 0) {
    return rowErr('CSV_YEAR', P_SITE, 'Row 1 falls before January 1 after the timestamp convention was applied.', 1, data[0].line);
  }

  // 6. DST handling (clock -> local standard time), strictly ordered rows
  const lst = new Float64Array(nData);
  let dstState = 0;
  let springRow = null;
  let fallRow = null;
  lst[0] = clock[0];
  for (let r = 1; r < nData; r += 1) {
    const d = clock[r] - clock[r - 1];
    const row = r + 1;
    if (timeBasis === 'local') {
      const prevEnd = (((clock[r - 1] % 1440) + 1440) % 1440) + intervalMin; // clock minute-of-day at the END of previous interval
      const dayDays = janFirstDays + Math.floor(clock[r - 1] / 1440);
      const sunday = weekdayOfDays(dayDays) === 0;
      if (d === intervalMin + 60 && dstState === 0 && prevEnd === 120 && sunday && clock[r - 1] >= 59 * 1440 && clock[r - 1] < 120 * 1440 + 1440) {
        dstState = 1; springRow = row;
      } else if (d === intervalMin - 60 && dstState === 1 && (prevEnd === 120 || prevEnd === 180) && sunday && clock[r - 1] >= 273 * 1440) {
        dstState = 0; fallRow = row;
      }
    }
    lst[r] = clock[r] - 60 * dstState;
    void d;
  }

  // 7. place rows into interval slots (local standard time), drop Feb 29, detect duplicates and disorder
  const leap = isLeap(Y);
  const yearMin = (leap ? 366 : 365) * 1440;
  const feb29Start = 59 * 1440;
  const feb29End = 60 * 1440;
  const slotsPerYear = HOURS_PER_YEAR * perHour;
  const slotRow = new Int32Array(slotsPerYear); // 0 = empty, else 1-based data row
  let droppedRows = 0;
  let prev = -Infinity;
  for (let r = 0; r < nData; r += 1) {
    const row = r + 1;
    const t = lst[r];
    if (t <= prev) {
      const isDup = t === prev;
      const hint = timeBasis === 'local' && !springRow && !fallRow
        ? ' If this is a daylight-saving change, only US/EU northern-hemisphere transitions (02:00 to 03:00 in spring, a repeated 01:00 or 02:00 hour in autumn, on a Sunday) are recognised; otherwise export local standard time.'
        : '';
      return rowErr(isDup ? 'CSV_DUPLICATE' : 'CSV_NON_MONOTONIC', P_SITE, `Row ${row} (line ${data[r].line}): the timestamp ${isDup ? 'repeats the previous row' : 'goes backwards'}; rows must be in strictly increasing time order.${hint}`, row, data[r].line);
    }
    prev = t;
    if (t < 0 || t >= yearMin) {
      return rowErr('CSV_YEAR', P_SITE, `Row ${row} (line ${data[r].line}): after conversion to local standard time this row falls outside calendar year ${Y}.`, row, data[r].line);
    }
    if (t % intervalMin !== 0) {
      return rowErr('CSV_TIMESTAMP', P_SITE, `Row ${row} (line ${data[r].line}): the time is not aligned to the ${intervalMin}-minute interval.`, row, data[r].line);
    }
    if (leap && t >= feb29Start && t < feb29End) { droppedRows += 1; continue; }
    const rel = leap && t >= feb29End ? t - 1440 : t;
    slotRow[rel / intervalMin] = row;
  }
  const droppedFeb29 = leap && droppedRows > 0;
  if (droppedFeb29) {
    warnings.push(warn('CSV_LEAP_DAY_DROPPED', MODULE,
      `${Y} is a leap year: the ${droppedRows} row(s) of February 29 were dropped to keep exactly 8,760 hours. Weekdays from March 1 on are shifted by one day against the real ${Y} calendar; they match calendar year ${calendarYearFor(Y)}, used for the weekday-based tariff periods.`));
  }

  // 8. aggregate to hours (an hour is present only when every sub-interval is present)
  const present = new Uint8Array(HOURS_PER_YEAR);
  const hourRow = new Int32Array(HOURS_PER_YEAR);
  const siteKw = new Float64Array(HOURS_PER_YEAR);
  const critKw = vCrit ? new Float64Array(HOURS_PER_YEAR) : null;
  let missing = 0;
  for (let h = 0; h < HOURS_PER_YEAR; h += 1) {
    let ok = true;
    let s = 0;
    let c = 0;
    for (let k = 0; k < perHour; k += 1) {
      const row = slotRow[h * perHour + k];
      if (row === 0) { ok = false; break; }
      s += vSite[row - 1];
      if (vCrit) c += vCrit[row - 1];
    }
    if (ok) {
      present[h] = 1;
      hourRow[h] = slotRow[h * perHour];
      siteKw[h] = s / perHour;
      if (critKw) critKw[h] = c / perHour;
    } else missing += 1;
  }

  // 9. missing hours: fill small gaps (warned) or fail with a row number
  let filled = 0;
  if (missing > 0) {
    const frac = missing / HOURS_PER_YEAR;
    const nearestRow = (h) => {
      for (let d = 0; d < HOURS_PER_YEAR; d += 1) {
        if (h - d >= 0 && present[h - d]) return hourRow[h - d];
        if (h + d < HOURS_PER_YEAR && present[h + d]) return hourRow[h + d];
      }
      return 1;
    };
    const firstMissing = present.indexOf(0);
    if (frac > max_gap_fraction) {
      const r = nearestRow(firstMissing);
      return fail([vErr('CSV_ROW_COUNT', P_SITE, `Only ${HOURS_PER_YEAR - missing} of ${HOURS_PER_YEAR} hours are present (${missing} missing, ${pct1(frac)} % > ${pct1(max_gap_fraction)} % allowed). The first missing hour is hour index ${firstMissing}, next to data row ${r} (line ${data[r - 1].line}).`, { row: r, line: data[r - 1].line, bound: { min: HOURS_PER_YEAR * (1 - max_gap_fraction), max: HOURS_PER_YEAR }, value: HOURS_PER_YEAR - missing })]);
    }
    let h = 0;
    const runs = [];
    while (h < HOURS_PER_YEAR) {
      if (present[h]) { h += 1; continue; }
      let e = h;
      while (e < HOURS_PER_YEAR && !present[e]) e += 1;
      runs.push([h, e]); // missing hours [h, e)
      h = e;
    }
    for (const [a, b] of runs) {
      if (b - a > max_gap_hours) {
        const r = nearestRow(a);
        return fail([vErr('CSV_GAP', P_SITE, `${b - a} consecutive hours are missing starting at hour index ${a} (next to data row ${r}, line ${data[r - 1].line}); gaps longer than ${max_gap_hours} h are not interpolated.`, { row: r, line: data[r - 1].line, bound: { min: 0, max: max_gap_hours }, value: b - a })]);
      }
    }
    for (const [a, b] of runs) {
      for (const arr of critKw ? [siteKw, critKw] : [siteKw]) {
        const left = a > 0 ? arr[a - 1] : null;
        const right = b < HOURS_PER_YEAR ? arr[b] : null;
        for (let i = a; i < b; i += 1) {
          if (left !== null && right !== null) arr[i] = left + ((right - left) * (i - a + 1)) / (b - a + 1);
          else arr[i] = left !== null ? left : right;
        }
      }
      filled += b - a;
    }
    const r0 = nearestRow(firstMissing);
    warnings.push(warn('CSV_GAPS_FILLED', MODULE,
      `${filled} missing hour(s) in ${runs.length} run(s) (first at hour index ${firstMissing}, near data row ${r0}) were filled by linear interpolation (edges hold the nearest value). This is below the ${pct1(max_gap_fraction)} % limit; review the source data.`));
  }

  if (critKw) {
    let clipped = 0;
    let firstH = -1;
    for (let h = 0; h < HOURS_PER_YEAR; h += 1) {
      if (critKw[h] > siteKw[h]) { clipped += 1; if (firstH < 0) firstH = h; }
    }
    if (clipped > 0) {
      warnings.push(warn('CRITICAL_CLIPPED', MODULE,
        `Critical load exceeds the site load in ${clipped} hour(s) (first at hour index ${firstH}); it will be clipped to the site load downstream. Check that the critical column is a subset of the site load.`, { result_key: 'annual.critical_kwh' }));
    }
  }

  if (timeBasis === 'local') {
    if (springRow || fallRow) {
      warnings.push(warn('CSV_DST_CONVERTED', MODULE,
        `Daylight-saving transitions were detected (spring forward at data row ${springRow ?? 'n/a'}, fall back at data row ${fallRow ?? 'n/a'}) and the timestamps were converted to local standard time.`, { severity: 'info' }));
    } else {
      warnings.push(warn('CSV_LOCAL_TIME_ASSUMED_STANDARD', MODULE,
        'The timestamp column is not named timestamp_lst and no daylight-saving transition was found; the times are treated as local standard time.', { severity: 'info' }));
    }
  }
  if (siteUnit === 'kWh' || critUnit === 'kWh') {
    warnings.push(warn('CSV_ENERGY_COLUMN_CONVERTED', MODULE,
      `Energy (kWh) column(s) were converted to average kW (kWh per ${intervalMin}-minute interval x ${kwhFactor}).`, { severity: 'info' }));
  }
  if (intervalMin !== 60) {
    warnings.push(warn('CSV_RESAMPLED_TO_HOURLY', MODULE, `${intervalMin}-minute data were averaged to hourly values.`, { severity: 'info' }));
  }

  return {
    ok: true,
    year: Y,
    calendar_year: calendarYearFor(Y),
    site_kw: siteKw,
    critical_kw: critKw,
    rows: HOURS_PER_YEAR,
    dropped_feb29: droppedFeb29,
    warnings,
    interval_minutes: intervalMin,
    input_rows: nData,
    time_basis: timeBasis,
    site_unit: siteUnit,
    critical_unit: critUnit,
    filled_hours: filled,
    dst: springRow || fallRow ? { spring_forward_row: springRow, fall_back_row: fallRow } : null,
    suggested_tier: 'L1',
  };
}

/**
 * Non-leap calendar year to use as site.load.year (schema requires non-leap, ADR 0002 section 1.2).
 * Non-leap data keeps its own year. For a leap year (Feb 29 dropped) the nearest non-leap year whose Jan 1 falls one
 * weekday later is chosen, so weekdays from March 1 on match the data exactly (January and February are off by one day).
 */
export function calendarYearFor(year) {
  if (!isLeap(year)) return year;
  const want = (weekdayOfDays(daysFromCivil(year, 1, 1)) + 1) % 7;
  for (let k = 1; k <= 12; k += 1) {
    for (const y of [year - k, year + k]) {
      if (!isLeap(y) && weekdayOfDays(daysFromCivil(y, 1, 1)) === want) return y;
    }
  }
  return year - 1;
}

/**
 * Convert a successful parse into the Site.load / Site.critical fields (plain number[]), tier L1 (user-labelled, REQ-DAT-02 AC1).
 */
export function toSiteLoad(parsed, { tier = 'L1', source_label = 'User-uploaded interval CSV' } = {}) {
  return {
    load: { tier, year: parsed.calendar_year, source_label, hourly_kw: Array.from(parsed.site_kw) },
    critical_hourly_kw: parsed.critical_kw ? Array.from(parsed.critical_kw) : null,
  };
}
