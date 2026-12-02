// Colocated tests for tariff.js (owner: tariff-incentive-analyst). Hand-computed values in comments.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTariff, buildRateIndex, computeBill } from './tariff.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = JSON.parse(fs.readFileSync(path.resolve(here, '../../../docs/artifacts/sample-tariff.json'), 'utf8'));

// Calendar fixture per ADR §2 (non-leap year 2025; Jan 1 2025 is a Wednesday = 3). Pure arithmetic, no Date.
function fixtureCalendar(year = 2025, jan1Weekday = 3) {
  const dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const N = 8760;
  const c = {
    year,
    month: new Uint8Array(N), day_of_month: new Uint8Array(N), day_of_year: new Uint16Array(N),
    hour_of_day: new Uint8Array(N), weekday: new Uint8Array(N), is_weekday: new Uint8Array(N),
    month_start_hour: new Int32Array(13),
  };
  let doy = 0;
  let h = 0;
  for (let m = 0; m < 12; m++) {
    c.month_start_hour[m] = h;
    for (let d = 1; d <= dim[m]; d++, doy++) {
      const wd = (jan1Weekday + doy) % 7;
      for (let hr = 0; hr < 24; hr++, h++) {
        c.month[h] = m + 1; c.day_of_month[h] = d; c.day_of_year[h] = doy; c.hour_of_day[h] = hr;
        c.weekday[h] = wd; c.is_weekday[h] = wd >= 1 && wd <= 5 ? 1 : 0;
      }
    }
  }
  c.month_start_hour[12] = N;
  return c;
}
const CAL = fixtureCalendar();
const hourOf = (doy, hr) => doy * 24 + hr; // doy 0-based
const flat = (kw) => new Float64Array(8760).fill(kw);

describe('validateTariff', () => {
  it('accepts the docs/artifacts sample tariff', () => {
    expect(validateTariff(SAMPLE)).toEqual({ ok: true });
  });
  it('rejects schema violations with field-level errors (REQ-ECO-02 AC4)', () => {
    const bad = structuredClone(SAMPLE);
    bad.energy_periods[0].hours = [12, 24];
    bad.export.mode = 'feed_in';
    bad.demand.on_peak_period_ids = ['nope'];
    delete bad.fixed_monthly;
    const r = validateTariff(bad);
    expect(r.ok).toBe(false);
    const paths = r.errors.map((e) => e.path);
    expect(paths).toContain('site.tariff.energy_periods.0.hours.1');
    expect(paths).toContain('site.tariff.export.mode');
    expect(paths).toContain('site.tariff.demand.on_peak_period_ids.0');
    expect(paths).toContain('site.tariff.fixed_monthly');
  });
  it('requires exactly one default period and no ratchet', () => {
    const bad = structuredClone(SAMPLE);
    bad.energy_periods[2].default = false;
    bad.demand.ratchet = { fraction: 0.8 };
    const codes = validateTariff(bad).errors.map((e) => e.path);
    expect(codes).toContain('site.tariff.energy_periods');
    expect(codes).toContain('site.tariff.demand.ratchet');
  });
});

describe('buildRateIndex', () => {
  const ri = buildRateIndex({ tariff: SAMPLE, calendar: CAL });
  it('classifies weekday/hour/month in LST, first match wins', () => {
    expect(ri.period_ids).toEqual(['on_peak', 'on_peak_winter', 'off_peak']);
    // Jan 6 2025 (Mon, doy 5) 07:00 → winter on-peak
    expect(ri.period_of_hour[hourOf(5, 7)]).toBe(1);
    expect(ri.energy_rate_usd_per_kwh[hourOf(5, 7)]).toBe(0.15);
    // Jan 4 2025 (Sat, doy 3) 07:00 → off-peak (weekdays only)
    expect(ri.period_of_hour[hourOf(3, 7)]).toBe(2);
    // Jul 1 2025 (Tue, doy 181) 12:00 → summer on-peak; 11:00 off-peak; 20:00 on; 21:00 off
    expect(ri.period_of_hour[hourOf(181, 12)]).toBe(0);
    expect(ri.period_of_hour[hourOf(181, 11)]).toBe(2);
    expect(ri.period_of_hour[hourOf(181, 20)]).toBe(0);
    expect(ri.period_of_hour[hourOf(181, 21)]).toBe(2);
    expect(ri.on_peak_mask[hourOf(181, 12)]).toBe(1);
    expect(ri.on_peak_mask[hourOf(181, 11)]).toBe(0);
  });
});

describe('computeBill', () => {
  const ri = buildRateIndex({ tariff: SAMPLE, calendar: CAL });

  // Hand calc, January 2025, sample tariff:
  //   weekdays in Jan 2025 = 23 (Wed/Thu/Fri ×5, Mon/Tue ×4); winter on-peak hours = 23 × 8 = 184; off-peak = 744 − 184 = 560.
  //   base 100 kW: 184×100×0.150 = 2760.00 ; 560×100×0.082 = 4592.00
  //   spike Sat Jan 4 14:00 = 300 kW (off-peak): +200×0.082 = 16.40
  //   spike Mon Jan 6 07:00 = 250 kW (on-peak):  +150×0.150 = 22.50  → energy = 7390.90
  //   facility demand 300 kW × 9.50 = 2850.00 ; on-peak demand 250 kW × 7.25 = 1812.50 ; fixed 85.00
  //   total = 7390.90 + 2850.00 + 1812.50 + 85.00 = 12138.40
  // A 500 kW spike in July must not change January's demand (per-month demand, never annual peak).
  const load = flat(100);
  load[hourOf(3, 14)] = 300;
  load[hourOf(5, 7)] = 250;
  load[hourOf(181, 15)] = 500; // Tue Jul 1 15:00, summer on-peak
  const bill = computeBill({ tariff: SAMPLE, calendar: CAL, rate_index: ri, import_kw: load, export_kw: flat(0) });
  const jan = bill.months[0];

  it('matches the hand-computed January bill with demand charges', () => {
    expect(jan.month).toBe(1);
    expect(jan.energy_usd).toBeCloseTo(7390.9, 9);
    expect(jan.facility_demand_kw).toBe(300);
    expect(jan.facility_demand_usd).toBeCloseTo(2850, 9);
    expect(jan.on_peak_demand_kw).toBe(250);
    expect(jan.on_peak_demand_usd).toBeCloseTo(1812.5, 9);
    expect(jan.fixed_usd).toBe(85);
    expect(jan.export_credit_usd).toBe(0);
    expect(jan.total_usd).toBeCloseTo(12138.4, 9);
  });

  it('bills demand per month, never on the annual peak (REQ-ECO-02 AC2)', () => {
    const jul = bill.months[6];
    expect(jul.facility_demand_kw).toBe(500);
    expect(jul.on_peak_demand_kw).toBe(500);
    expect(bill.months[1].facility_demand_kw).toBe(100); // February untouched
    expect(bill.months[0].facility_demand_kw).toBe(300);
    // annual demand = Σ monthly, not 12 × annual peak
    const sumDemand = bill.months.reduce((s, m) => s + m.facility_demand_usd + m.on_peak_demand_usd, 0);
    expect(bill.demand_usd).toBeCloseTo(sumDemand, 9);
    expect(bill.demand_usd).toBeLessThan(12 * 500 * (9.5 + 7.25));
  });

  it('totals equal the sum of months and emit the holidays info warning', () => {
    const s = bill.months.reduce((a, m) => a + m.total_usd, 0);
    expect(bill.total_usd).toBeCloseTo(s, 6);
    expect(bill.fixed_usd).toBe(12 * 85);
    expect(bill.warnings.map((w) => w.code)).toContain('TARIFF_HOLIDAYS_NOT_MODELLED');
  });

  it('throws on wrong length or negative flows', () => {
    expect(() => computeBill({ tariff: SAMPLE, calendar: CAL, rate_index: ri, import_kw: new Float64Array(10), export_kw: null })).toThrow();
    const neg = flat(1); neg[5] = -1;
    expect(() => computeBill({ tariff: SAMPLE, calendar: CAL, rate_index: ri, import_kw: neg, export_kw: null })).toThrow();
  });
});

describe('export modes', () => {
  // January: import flat 10 kW; export 20 kW on Mon Jan 6 07:00 (on-peak 0.150) and Sat Jan 4 12:00 (off-peak 0.082).
  const imp = flat(10);
  const exp = flat(0);
  exp[hourOf(5, 7)] = 20;
  exp[hourOf(3, 12)] = 20;
  const run = (mode, rate_kwh) => {
    const t = structuredClone(SAMPLE);
    t.export = rate_kwh === undefined ? { mode } : { mode, rate_kwh };
    return computeBill({ tariff: t, calendar: CAL, rate_index: buildRateIndex({ tariff: t, calendar: CAL }), import_kw: imp, export_kw: exp });
  };

  it('net_billing credits exports at the avoided-cost rate', () => {
    const b = run('net_billing', 0.045);
    expect(b.months[0].export_credit_usd).toBeCloseTo(40 * 0.045, 12); // 1.80
    expect(b.export_credit_usd).toBeCloseTo(1.8, 12);
  });
  it('net_metering credits exports at the retail rate of the export hour', () => {
    const b = run('net_metering');
    expect(b.months[0].export_credit_usd).toBeCloseTo(20 * 0.15 + 20 * 0.082, 12); // 4.64
  });
  it("'none' gives 0 export credit and warns that exports are uncompensated (REQ-ECO-02 AC3)", () => {
    const b = run('none');
    expect(b.export_credit_usd).toBe(0);
    expect(b.warnings.map((w) => w.code)).toContain('EXPORT_NOT_COMPENSATED');
  });
  it('net_metering credit is capped at the month energy charge and carried forward', () => {
    const t = structuredClone(SAMPLE);
    t.export = { mode: 'net_metering' };
    const i0 = flat(0);
    const e0 = flat(0);
    e0[hourOf(3, 12)] = 1000; // Jan: 1000 kWh × 0.082 = 82.00 credit, energy charge 0
    i0[hourOf(40, 12)] = 500; // Feb 10 (Mon) 12:00 off-peak in Feb (winter peak hours 6–9, 18–21): 500 × 0.082 = 41.00
    const b = computeBill({ tariff: t, calendar: CAL, rate_index: buildRateIndex({ tariff: t, calendar: CAL }), import_kw: i0, export_kw: e0 });
    expect(b.months[0].export_credit_usd).toBe(0);
    expect(b.months[1].export_credit_usd).toBeCloseTo(41, 9);
    expect(b.export_credit_usd).toBeCloseTo(41, 9);
    expect(b.warnings.map((w) => w.code)).toContain('NEM_EXCESS_FORFEITED');
  });
});
