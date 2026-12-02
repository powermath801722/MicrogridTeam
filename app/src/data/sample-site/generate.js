// generate.js: deterministic synthetic load generators for the two generated sample sites.
// Owner: data-schema-engineer (Sam). Contract: ADR 0002 section 5.2; REQ-DAT-03.
//
//   harbor-school    : mulberry32 seed 101  (K-12 school: weekday daytime load, summer dip)
//   riverside-water  : mulberry32 seed 202  (water-treatment plant: flat 24/7 base + pumping peaks)
//
// SYNTHETIC: not measured data and not a real facility. Year 2025 (non-leap), local standard time,
// hour-beginning; Jan 1 2025 is a Wednesday. Only + - * / and comparisons are used (no trig/exp/log) and
// every value is rounded to 0.1 kW, so the output is identical on any JS engine. No Date, no Math.random.

export const SEED_SCHOOL = 101;
export const SEED_WATER = 202;
export const GEN_YEAR = 2025;

/** mulberry32 PRNG, returns floats in [0, 1). The seed is written next to every call below. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const r1 = (x) => Math.round(x * 10) / 10;
const tri = (doy, peak) => {
  let d = doy - peak;
  if (d < 0) d = -d;
  if (d > 182.5) d = 365 - d;
  return 1 - d / 182.5; // 1 at the peak day, 0 half a year away
};
/** Irwin-Hall noise: sum of 4 uniforms minus 2, roughly zero-mean, range (-2, 2); no log/cos needed. */
const noise = (rng) => rng() + rng() + rng() + rng() - 2;

function* hours() {
  let h = 0;
  let doy = 0;
  for (let m = 0; m < 12; m += 1) {
    for (let d = 0; d < DIM[m]; d += 1) {
      const weekday = (3 + doy) % 7; // 0 = Sunday; Jan 1 2025 = Wednesday
      for (let hr = 0; hr < 24; hr += 1) {
        yield { h, doy, month: m + 1, hr, weekday, weekend: weekday === 0 || weekday === 6 };
        h += 1;
      }
      doy += 1;
    }
  }
}

/** Harbor school (seed 101). Returns { site_kw, critical_kw } as number[8760]. */
export function generateSchool() {
  const rng = mulberry32(101); // seed 101
  const site = [];
  const crit = [];
  for (const t of hours()) {
    const cool = tri(t.doy, 200);
    const heat = tri(t.doy, 15);
    const hvacNeed = 0.35 + 0.65 * (cool > heat ? cool : heat);
    const summer = t.doy >= 165 && t.doy <= 226; // about Jun 15 to Aug 15
    let occ = 0;
    if (!t.weekend) {
      if (t.hr >= 7 && t.hr <= 15) occ = 1;
      else if (t.hr === 6 || t.hr === 16) occ = 0.5;
      else if (t.hr >= 17 && t.hr <= 19) occ = 0.2; // after-school activities, cleaning
    }
    if (summer) occ *= 0.15; // summer programs only
    const base = 18; // security, IT closet, kitchen refrigeration
    const plug = 85 * occ;
    const hvac = (30 + 120 * hvacNeed) * (occ + 0.12);
    const kw = base + plug + hvac + 3 * noise(rng);
    const s = r1(kw < 12 ? 12 : kw);
    const c = r1(Math.min(s, 20 + 0.25 * (s - 18)));
    site.push(s);
    crit.push(c < 10 ? 10 : c);
  }
  return { site_kw: site, critical_kw: crit };
}

/** Riverside water plant (seed 202). Returns { site_kw, critical_kw } as number[8760]. */
export function generateWaterPlant() {
  const rng = mulberry32(202); // seed 202
  const site = [];
  const crit = [];
  for (const t of hours()) {
    const cool = tri(t.doy, 200);
    const base = 190 + 22 * cool; // blowers, UV, SCADA: flat 24/7, slightly higher in summer
    let pump = 0;
    if (t.hr >= 5 && t.hr <= 8) pump = 110 * (0.8 + 0.4 * cool);
    else if (t.hr >= 17 && t.hr <= 21) pump = 90 * (0.8 + 0.4 * cool);
    if (t.weekend) pump *= 0.85;
    const burst = rng() < 0.08 ? 60 : 0; // lift-station pump start
    const kw = base + pump + burst + 5 * noise(rng);
    const s = r1(kw);
    const c = r1(Math.min(s, 0.8 * s));
    site.push(s);
    crit.push(c);
  }
  return { site_kw: site, critical_kw: crit };
}
