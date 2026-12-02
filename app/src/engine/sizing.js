// sizing.js: grid-search sizing (ADR 0002 §3.11, REQ-ENG-13, docs/06 §6.4/§6.6).
// Owner: dispatch-optimization-engineer (Ingrid).
//
// Search space (docs/06 §6.4 [S19 H][S20 M]):
//   PV      10 values: i/9 × roof limit, i = 0..9; roof limit = site.roof_area_m2 × pv_density (0.18 kWdc/m2, user/M).
//   BESS    10 values: i/9 × 4 × average daily critical kWh (usable), i = 0..9; durations {1, 2, 4} h (kW = kWh/h);
//           kWh = 0 has no duration (one "no battery" option). Nameplate = usable × the base design's
//           nameplate/usable ratio (1.0 when the base design has no battery).
//   Genset  with site.existing_genset: ONLY 'existing' (decision D1, Grace F-01, life safety: the search never removes
//           or replaces an existing emergency generator; that needs the engineer of record and the AHJ, NFPA 110 [S51 M]).
//           Without one: fixed order 'none', 'new' (rated = 1.25 × critical peak, tank = goal duration × full-rated
//           fuel rate, emergency-only).
//   -> 10 × 28 × 1 = 280 candidates with an existing genset, 10 × 28 × 2 = 560 without (docs/06: "~600").
// Objective: after-tax NPV (finance.npv_usd), subject to the resilience goal (outage.goal.pass), the area limit (by
// construction) and an optional budget cap (capex_total_usd <= budget_cap_usd).
//
// 3 s budget (REQ-ENG-13 AC1). Measured cost per candidate in Node 22 on the sample site: outage.js ~24 ms at 72 h,
// dispatch ~4-5 ms (screening tolerance), the rest ~4 ms. Documented shortcuts (ADR 0002 §3.12 permits them):
//   S1. Every candidate is evaluated with runAnalysis(..., { fast: true }) (one shared code path with the UI run):
//       year-1 dispatch, outage at the goal duration only, exact outage skip when the genset alone covers it.
//   S2. Budget pre-filter: capex from finance.buildCapexLines (exactly the capex runAnalysis reports) before simulating.
//   S4. Lazy survival: NPV first; outage only in NPV order until top-5 is filled and a survival-1 design dominates the rest (exact).
//   S3. Coarse-to-fine: stage 1 evaluates PV indices {0,3,6,9} × BESS indices {0,3,6,9} × all durations × all
//       gensets; stage 2 evaluates the full-grid neighbourhood (PV ±2, BESS ±2, all durations) of the stage-1
//       incumbent with its genset option. `exhaustive: true` evaluates every candidate (tests use it to check S3).
// NPVs in the returned candidates are screening values; the UI re-runs runAnalysis (full mode) on the chosen design.
//
// Pure and deterministic: fixed iteration order, ties broken by candidate index; onProgress never affects results.

import { val } from './schema.js';
import { warn } from './errors.js';
import { resolveCriticalLoad, loadStats } from './load.js';
import { buildCapexLines } from './finance.js';
import { screenCandidate } from './index.js';

export const PV_STEPS = 10;
export const BESS_STEPS = 10;
export const DURATIONS_H = Object.freeze([1, 2, 4]);
export const NEW_GENSET_FACTOR = 1.25;
export const BESS_MAX_DAILY_CRITICAL_MULTIPLE = 4;
const COARSE_IDX = Object.freeze([0, 3, 6, 9]);
const REFINE_RADIUS = 2;

const clone = (x) => JSON.parse(JSON.stringify(x));

function siteLimits(site, design, assumptions) {
  const density = val(assumptions.pv_density_kwdc_per_m2);
  const pvMax = (site.roof_area_m2 || 0) * density;
  const crit = resolveCriticalLoad({
    site_kw: site.load.hourly_kw, mode: site.critical.mode, percent: val(site.critical.percent),
    flat_kw: site.critical.flat_kw, hourly_kw: site.critical.hourly_kw,
  });
  const cs = loadStats(crit.critical_kw);
  const bessMax = BESS_MAX_DAILY_CRITICAL_MULTIPLE * (cs.annual_kwh / 365);
  const b = design.bess || {};
  const ratio = b.kwh_usable > 0 && b.kwh_nameplate >= b.kwh_usable ? b.kwh_nameplate / b.kwh_usable : 1;
  return { pvMax, bessMax, ratio, critPeak: cs.peak_kw };
}

function gensetOptions(site, design) {
  const g = design.genset;
  const D = site.resilience_goal.duration_h;
  const opts = [];
  const base = { ...clone(g), dispatch_mode: 'emergency_only', permit_non_emergency_tier4: false };
  const existing = !!(site.existing_genset && site.existing_genset.rated_kw > 0);
  if (existing) {
    // D1: keep the existing emergency genset in every candidate; no 'none' and no 'new' (replacement) option.
    opts.push({ id: 'existing', g: { ...base, source: 'existing', rated_kw: site.existing_genset.rated_kw,
      tank_gal: site.existing_genset.tank_gal, fuel: site.existing_genset.fuel || g.fuel } });
  } else {
    opts.push({ id: 'none', g: { ...base, source: 'none', rated_kw: 0, tank_gal: 0 } });
  }
  return { opts, D, base, existing };
}

/**
 * Candidate grid (ADR §3.11). Each entry: { index, pv_i, bess_i, duration_h|null, genset_option, design }.
 * Fixed order: PV, then BESS (kWh 0 first, then durations), then genset options.
 */
export function buildCandidateGrid({ site, design, assumptions }) {
  const lim = siteLimits(site, design, assumptions);
  const { opts, D, base, existing } = gensetOptions(site, design);
  if (!existing) {
    const newRated = NEW_GENSET_FACTOR * lim.critPeak;
    const f0 = val(design.genset.f0_gal_per_h_per_kw);
    const f1 = val(design.genset.f1_gal_per_kwh);
    opts.push({ id: 'new', g: { ...base, source: 'new', rated_kw: newRated, tank_gal: D * (f0 * newRated + f1 * newRated) } });
  }

  const out = [];
  for (let pi = 0; pi < PV_STEPS; pi++) {
    const kwdc = (lim.pvMax * pi) / (PV_STEPS - 1);
    for (let bi = 0; bi < BESS_STEPS; bi++) {
      const kwh = (lim.bessMax * bi) / (BESS_STEPS - 1);
      const durs = bi === 0 ? [null] : DURATIONS_H;
      for (const dur of durs) {
        for (const o of opts) {
          const d = clone(design);
          d.pv.kwdc = kwdc;
          if (d.pv.mount !== 'carport') d.pv.mount = 'roof';
          d.bess.kwh_usable = kwh;
          d.bess.kwh_nameplate = kwh * lim.ratio;
          d.bess.kw = dur === null ? 0 : kwh / dur;
          d.genset = clone(o.g);
          out.push({ index: out.length, pv_i: pi, bess_i: bi, duration_h: dur, genset_option: o.id, design: d });
        }
      }
    }
  }
  return out;
}

/**
 * Default evaluator: the shared runAnalysis composition in screening mode (index.js screenCandidate), NPV first and
 * survival deferred. Returns { ok, capex_usd, npv_usd, survival() -> { fraction_survived, meets_goal } }.
 * Injected evaluators may instead return fraction_survived and meets_goal directly.
 */
export function evaluateCandidate(site, design, assumptions) {
  return screenCandidate(site, design, assumptions);
}

/** Capex of a candidate without simulating (identical to runAnalysis's capex_total_usd). */
export function candidateCapex(design, assumptions, pv_kwac) {
  const capex = {};
  for (const k of Object.keys(assumptions.capex)) capex[k] = val(assumptions.capex[k]);
  const lines = buildCapexLines({
    design: { pv: { mount: design.pv.mount }, bess: { siting: design.bess.siting },
      genset: { source: design.genset.source, rated_kw: design.genset.rated_kw } },
    capex,
    sizes: { pv_kwdc: design.pv.kwdc, pv_kwac, bess_kwh_usable: design.bess.kw > 0 ? design.bess.kwh_usable : 0,
      bess_kw: design.bess.kw > 0 ? design.bess.kwh_usable > 0 ? design.bess.kw : 0 : 0,
      genset_new_kw: design.genset.source === 'new' ? design.genset.rated_kw : 0 },
  });
  let s = 0;
  for (const l of lines) s += l.cost_usd;
  return s;
}

/**
 * Pareto set maximizing (npv_usd, fraction_survived). Input: evaluated entries with { index, npv_usd,
 * fraction_survived }. Output sorted by survival desc, then NPV desc, then index. Exact duplicates keep the lowest index.
 */
export function paretoFront(entries) {
  const sorted = entries.slice().sort((a, b) =>
    b.fraction_survived - a.fraction_survived || b.npv_usd - a.npv_usd || a.index - b.index);
  const front = [];
  let bestNpv = -Infinity;
  for (const e of sorted) {
    // e has survival <= every earlier entry; it is non-dominated iff its NPV beats every earlier NPV.
    if (e.npv_usd > bestNpv) {
      front.push(e);
      bestNpv = e.npv_usd;
    }
  }
  return front;
}

/** Rank by NPV desc, then capex asc, then index. */
export function rankByNpv(entries) {
  return entries.slice().sort((a, b) => b.npv_usd - a.npv_usd || a.capex_usd - b.capex_usd || a.index - b.index);
}

function toCandidate(e, rank) {
  return {
    rank, design: e.design, capex_usd: e.capex_usd, npv_usd: e.npv_usd, fraction_survived: e.fraction_survived,
    meets_goal: e.meets_goal, on_boundary: { pv: e.pv_i === PV_STEPS - 1 || e.pv_i === 0, bess_kwh: e.bess_i === BESS_STEPS - 1 || e.bess_i === 0 },
    sizes: { pv_kwdc: e.design.pv.kwdc, bess_kwh_usable: e.design.bess.kwh_usable, bess_kw: e.design.bess.kw,
      duration_h: e.duration_h, genset_option: e.genset_option, genset_kw: e.design.genset.rated_kw },
  };
}

/**
 * @param {object} site @param {object} baseDesign @param {object} assumptions
 * @param {{ budget_cap_usd?: number|null, onProgress?: Function|null, exhaustive?: boolean, evaluate?: Function, grid?: object[] }} opts
 *   evaluate(site, design, assumptions) -> { ok, capex_usd, npv_usd, fraction_survived, meets_goal } (tests inject a toy model)
 */
export function runSizing(site, baseDesign, assumptions, { budget_cap_usd = null, onProgress = null, exhaustive = false, evaluate = evaluateCandidate, grid = null } = {}) {
  const warnings = [];
  const all = grid || buildCandidateGrid({ site, design: baseDesign, assumptions });
  const dc_ac = val(baseDesign.pv.dc_ac_ratio);
  const hasCap = budget_cap_usd !== null && budget_cap_usd !== undefined;
  const capOk = (c) => {
    if (!hasCap) return true;
    const kwac = dc_ac > 0 ? c.design.pv.kwdc / dc_ac : 0;
    return candidateCapex(c.design, assumptions, kwac) <= budget_cap_usd;
  };
  const results = new Array(all.length).fill(undefined); // index -> entry | null (skipped)
  let errorsSeen = 0;
  let done = 0;
  let total = all.length;
  let survivalRuns = 0;
  const progress = () => { if (onProgress) onProgress(Math.min(done, total), total); };
  const evalOne = (c) => {
    if (results[c.index] !== undefined) return;
    done++;
    let entry = null;
    if (capOk(c)) {
      const r = evaluate(site, c.design, assumptions);
      if (!r || !r.ok) errorsSeen++;
      else if (!hasCap || r.capex_usd <= budget_cap_usd) {
        entry = { ...c, capex_usd: r.capex_usd, npv_usd: r.npv_usd, fraction_survived: null, meets_goal: null, _survival: r.survival || null };
        if (typeof r.fraction_survived === 'number') { entry.fraction_survived = r.fraction_survived; entry.meets_goal = r.meets_goal === true; }
      }
    }
    results[c.index] = entry;
    progress();
  };
  const resolve = (e) => {
    if (e.fraction_survived === null) {
      const s = e._survival();
      survivalRuns++;
      e.fraction_survived = s.fraction_survived;
      e.meets_goal = s.meets_goal === true;
    }
    return e;
  };
  const evaluatedList = () => results.filter(Boolean);
  const byNpv = (list) => rankByNpv(list);

  if (exhaustive) {
    for (const c of all) evalOne(c);
  } else {
    const coarse = all.filter((c) => COARSE_IDX.includes(c.pv_i) && COARSE_IDX.includes(c.bess_i));
    total = coarse.length + (2 * REFINE_RADIUS + 1) ** 2 * DURATIONS_H.length;
    for (const c of coarse) evalOne(c);
    // Incumbent: highest-NPV coarse candidate meeting the goal (survival resolved lazily in NPV order);
    // if none meets it, the highest-survival one.
    let inc = null;
    const ranked0 = byNpv(evaluatedList());
    for (const e of ranked0) if (resolve(e).meets_goal) { inc = e; break; }
    if (!inc && ranked0.length) inc = ranked0.slice().sort((a, b) => b.fraction_survived - a.fraction_survived || b.npv_usd - a.npv_usd || a.index - b.index)[0];
    if (inc) {
      for (const c of all) {
        if (c.genset_option === inc.genset_option && Math.abs(c.pv_i - inc.pv_i) <= REFINE_RADIUS &&
          Math.abs(c.bess_i - inc.bess_i) <= REFINE_RADIUS) evalOne(c);
      }
    }
    warnings.push(warn('SIZING_COARSE_TO_FINE', 'sizing',
      `Screening search: ${done} of ${all.length} grid candidates evaluated (coarse grid, then the neighbourhood of the best); NPVs are year-1-scaled screening values.`,
      { severity: 'info' }));
  }
  done = total;
  progress();

  // Exact lazy survival: walk candidates in NPV order. A candidate needs its survival only while fewer than 5
  // feasible designs have been found (top-5) or no higher-NPV candidate has survival 1 (Pareto). Every candidate
  // after that point is provably outside the top 5 and weakly dominated, so it is left out of both lists.
  const ranked = byNpv(evaluatedList());
  const resolved = [];
  let feasibleCount = 0;
  let maxSurv = -1;
  for (const e of ranked) {
    if (feasibleCount >= 5 && maxSurv >= 1) break;
    resolve(e);
    resolved.push(e);
    if (e.meets_goal) feasibleCount++;
    if (e.fraction_survived > maxSurv) maxSurv = e.fraction_survived;
  }
  resolved.sort((a, b) => a.index - b.index);
  if (errorsSeen > 0) {
    warnings.push(warn('SIZING_CANDIDATE_INVALID', 'sizing', `${errorsSeen} candidate(s) failed validation and were skipped.`, { severity: 'warn' }));
  }
  const feasible = rankByNpv(resolved.filter((e) => e.meets_goal));
  const top = feasible.slice(0, 5).map((e, i) => toCandidate(e, i + 1));
  const pareto = paretoFront(resolved).map((e, i) => toCandidate(e, i + 1));
  if (!feasible.length && resolved.length) {
    warnings.push(warn('SIZING_NO_FEASIBLE', 'sizing', 'No evaluated candidate meets the resilience goal within the constraints; see the Pareto set for the trade-off.', { severity: 'warn', result_key: 'sizing.pareto' }));
  }
  const boundary_warnings = [];
  if (top.length) {
    const b = feasible[0];
    if (b.pv_i === PV_STEPS - 1) boundary_warnings.push(warn('SIZING_BOUNDARY_PV_MAX', 'sizing', 'The best design uses the full roof PV limit; more PV area (e.g. a carport) may improve it.', { severity: 'info', result_key: 'sizing.top' }));
    if (b.pv_i === 0) boundary_warnings.push(warn('SIZING_BOUNDARY_PV_MIN', 'sizing', 'The best design has no PV (lower search boundary); a finer PV grid near zero may change the result.', { severity: 'info', result_key: 'sizing.top' }));
    if (b.bess_i === BESS_STEPS - 1) boundary_warnings.push(warn('SIZING_BOUNDARY_BESS_MAX', 'sizing', 'The best design is at the largest battery searched (4 × average daily critical energy); widen the search.', { severity: 'warn', result_key: 'sizing.top' }));
    if (b.bess_i === 0) boundary_warnings.push(warn('SIZING_BOUNDARY_BESS_MIN', 'sizing', 'The best design has no battery (lower search boundary); a finer battery grid near zero may change the result.', { severity: 'info', result_key: 'sizing.top' }));
  }
  return {
    candidates_evaluated: evaluatedList().length, survival_evaluated: survivalRuns, top, pareto, boundary_warnings,
    best_design: top.length ? top[0].design : null, warnings,
  };
}
