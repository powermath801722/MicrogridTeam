import { describe, it, expect } from 'vitest';
import { buildCalendar, HOURS_PER_YEAR } from './time.js';

describe('buildCalendar', () => {
  it('2025: 8,760 hours, Jan 1 is a Wednesday, month bounds non-leap', () => {
    const c = buildCalendar({ year: 2025 });
    expect(c.month.length).toBe(HOURS_PER_YEAR);
    expect(c.weekday[0]).toBe(3);
    expect(Array.from(c.month_start_hour)).toEqual([0, 744, 1416, 2160, 2880, 3624, 4344, 5088, 5832, 6552, 7296, 8016, 8760]);
    expect(c.month[8759]).toBe(12);
    expect(c.day_of_month[8759]).toBe(31);
    expect(c.hour_of_day[8759]).toBe(23);
    expect(c.day_of_year[8759]).toBe(364);
    expect(c.is_weekday[0]).toBe(1);
    expect(c.is_weekday[24 * 3]).toBe(0); // Sat Jan 4
  });
  it('leap year 2024 drops Feb 29: Mar 1 2024 (Friday) keeps its true weekday', () => {
    const c = buildCalendar({ year: 2024 });
    const h = c.month_start_hour[2];
    expect(c.month[h]).toBe(3);
    expect(c.day_of_month[h]).toBe(1);
    expect(c.weekday[h]).toBe(5);
    expect(c.month.length).toBe(8760);
  });
  it('is deterministic', () => {
    expect(JSON.stringify(Array.from(buildCalendar({ year: 2025 }).weekday))).toBe(JSON.stringify(Array.from(buildCalendar({ year: 2025 }).weekday)));
  });
});
