// time.js: the shared 8,760-hour calendar (ADR 0002 §0.1, §2).
// Owner: dispatch-optimization-engineer (Ingrid).
// Time base: h = 0 is Jan 1 00:00–01:00 local standard time, hour-beginning; no DST ever (REQ-ENG-01, REQ-NEG-03).
// Leap years: the calendar always has 365 days; Feb 29 is skipped (matches load.js dropping Feb 29, ADR A-3),
// so weekdays after Feb 28 continue from Mar 1's true weekday.
// Determinism: `new Date(Date.UTC(y, 0, 1))` is the only Date use under src/engine/ (allowed here by ADR §0.4 rule 1).

export const HOURS_PER_YEAR = 8760;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/**
 * @param {{ year?: number }} args
 * @returns {import('./types').Calendar}
 */
export function buildCalendar({ year = 2025 } = {}) {
  const y = Math.floor(Number(year));
  if (!Number.isFinite(y)) throw new TypeError('buildCalendar: year must be a number');
  const month = new Uint8Array(HOURS_PER_YEAR);
  const day_of_month = new Uint8Array(HOURS_PER_YEAR);
  const day_of_year = new Uint16Array(HOURS_PER_YEAR);
  const hour_of_day = new Uint8Array(HOURS_PER_YEAR);
  const weekday = new Uint8Array(HOURS_PER_YEAR);
  const is_weekday = new Uint8Array(HOURS_PER_YEAR);
  const month_start_hour = new Int32Array(13);

  let wd = new Date(Date.UTC(y, 0, 1)).getUTCDay(); // 0 = Sunday
  const leap = isLeap(y);
  let doy = 0;
  let h = 0;
  for (let m = 0; m < 12; m++) {
    month_start_hour[m] = h;
    for (let d = 1; d <= DAYS_IN_MONTH[m]; d++) {
      for (let hr = 0; hr < 24; hr++, h++) {
        month[h] = m + 1;
        day_of_month[h] = d;
        day_of_year[h] = doy;
        hour_of_day[h] = hr;
        weekday[h] = wd;
        is_weekday[h] = wd >= 1 && wd <= 5 ? 1 : 0;
      }
      doy++;
      wd = (wd + 1) % 7;
      if (leap && m === 1 && d === 28) wd = (wd + 1) % 7; // skip Feb 29
    }
  }
  month_start_hour[12] = h;
  return { year: y, month, day_of_month, day_of_year, hour_of_day, weekday, is_weekday, month_start_hour };
}
