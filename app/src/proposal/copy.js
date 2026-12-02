// Proposal copy builder (owner: proposal-copywriter). ADR 0002 section 7. REQ-PRO-01, REQ-PRO-04, REQ-ECO-08.
// Pure and deterministic: no LLM, no network, no Date. Prose lives in `paragraphs` (no engine numbers);
// every number lives in a `claims[]` entry whose text is built from format.js applied to resolveResultKey(result, resultKey).
import {
  formatUsd, formatPct, formatYears, formatTonnes, formatKw, formatKwh, resolveResultKey,
} from './format.js';
import {
  DISCLAIMER as DISCLAIMER_TEXT, QUALIFIED_REVIEWERS, SCREENING_BANNER, DEMAND_UPPER_BOUND_NOTE,
  SURVIVAL_CAVEATS, SURVIVAL_CAVEAT_FALLBACK, GENSET_RELIABILITY_CAVEAT, MARKET_BASED_NOTES, MARKET_BASED_FALLBACK,
  ITC_ADVISER_CAVEAT, SOLAR_ITC_DEADLINE, FEOC_NOT_ATTESTED_NOTE, FEOC_ATTESTED_NOTE, SYNTHETIC_NOTE,
  PERMIT_AHJ_NOTE, ENGINEERING_STUDIES_REQUIRED,
} from '../content/disclaimers.js';
import { LABELS } from '../content/ui.js';

export const SECTION_IDS = ['cover', 'executive_summary', 'site_and_load', 'recommended_system', 'resilience', 'economics',
  'incentives', 'emissions', 'codes_and_standards', 'bess_fire_safety', 'assumptions_and_sources', 'next_steps'];
export const DISCLAIMER = DISCLAIMER_TEXT;

const TIER_TEXT = Object.freeze({
  L1: 'utility interval data (tier L1)',
  L2: 'submetered data (tier L2)',
  synthetic: 'a synthetic sample, not a real facility',
});

const ITC_REASON_TEXT = Object.freeze({
  MISSING_DATES: 'the construction start date or placed-in-service date is missing',
  MISSING_BOC: 'the construction start date is missing',
  MISSING_PIS: 'the placed-in-service date is missing',
  FEOC_NOT_ATTESTED: 'foreign-entity-of-concern compliance has not been attested',
  SOLAR_DEADLINE_MISSED: 'the solar deadline was missed',
  DEADLINE_MISSED: 'the solar deadline was missed',
  PHASE_DOWN_NOT_MODELLED: 'the phase-down schedule is not modelled',
});

// Local helpers for values format.js does not cover (hours, rates, grid factors). Hand-rolled, en-US, deterministic.
function group(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function fmtNum(n, decimals = 0) {
  const neg = n < 0;
  const [i, f] = Math.abs(n).toFixed(decimals).split('.');
  return (neg ? '-' : '') + group(i) + (f ? '.' + f : '');
}
const fmtHours = (h) => `${fmtNum(h, h % 1 === 0 ? 0 : 1)} hours`;
const fmtUsdPerKwh = (v) => `$${fmtNum(v, 3)} per kWh`;
const fmtLbMwh = (v) => `${fmtNum(v, 1)} lb CO2e per MWh`;

/** Builds the proposal copy from a Result. `assumptions` is accepted for provenance wording only. */
export function buildProposalCopy(result, assumptions) {
  const tier = result.labels.load_tier;
  const screening = result.labels.screening === true;
  const claimOf = (resultKey, caveat, render) => {
    const v = resolveResultKey(result, resultKey);
    return { text: render(v), resultKey, dataTier: tier, caveat: caveat ?? null };
  };
  const usd = (key, lead, caveat) => claimOf(key, caveat, (v) => `${lead}: ${formatUsd(v)}`);
  const kwh = (key, lead, caveat) => claimOf(key, caveat, (v) => `${lead}: ${formatKwh(v)}`);
  const kw = (key, lead, caveat) => claimOf(key, caveat, (v) => `${lead}: ${formatKw(v)}`);
  const kg = (key, lead, caveat) => claimOf(key, caveat, (v) => `${lead}: ${formatTonnes(v)} CO2e`);

  const survivalCaveat = `${SURVIVAL_CAVEATS[result.labels.survival_caveat_key] ?? SURVIVAL_CAVEAT_FALLBACK} ${GENSET_RELIABILITY_CAVEAT}`;
  const hasGenset = Number(resolveResultKey(result, 'design.genset.rated_kw')) > 0;
  const outdoor = resolveResultKey(result, 'design.bess.siting') !== 'indoor';
  const hasBess = Number(resolveResultKey(result, 'design.bess.kw')) > 0;
  const hasPv = Number(resolveResultKey(result, 'design.pv.kwdc')) > 0;
  const screeningNote = screening ? [SCREENING_BANNER] : [];
  const sections = [];
  const add = (id, heading, paragraphs, claims) => sections.push({ id, heading, paragraphs, claims });

  add('cover', 'Microgrid feasibility study',
    ['An estimated feasibility study for a solar, battery and generator microgrid. Figures are estimates from a simulation of this site, not quotes or commitments.',
      ...(result.site.synthetic ? [SYNTHETIC_NOTE] : []), ...screeningNote],
    []);

  const esClaims = [
    usd('finance.capex_total_usd', 'Estimated installed cost before incentives'),
    usd('annual.bill_savings_usd', 'Estimated first-year utility bill savings',
      result.annual.demand_savings_usd ? DEMAND_UPPER_BOUND_NOTE : null),
    usd('finance.npv_usd', 'Estimated net present value over the study horizon'),
    claimOf('finance.simple_payback_years', null, (v) =>
      v == null ? `Estimated simple payback: ${LABELS.neverWithinHorizon}` : `Estimated simple payback: ${formatYears(v)}`),
  ];
  if (hasBess || hasGenset) {
    esClaims.push(claimOf('outage.fraction_survived', survivalCaveat, (v) =>
      `Estimated share of simulated outage start times in which critical load is served for the full outage: ${formatPct(v)}`));
  }
  add('executive_summary', 'Executive summary',
    ['This summary gives estimated results from an hourly simulation. Savings and returns depend on the assumptions listed later in this document.',
      ...screeningNote, ENGINEERING_STUDIES_REQUIRED],
    esClaims);

  add('site_and_load', 'Site and load data',
    [`The study uses ${TIER_TEXT[tier] ?? 'screening-level load data'}.`,
      ...(screening ? [SCREENING_BANNER, 'Obtain utility interval data before relying on any peak, savings or resilience figure.'] : []),
      'Critical load is the part of the site that must stay powered in an outage; only critical load is served while islanded.'],
    [
      claimOf('labels.load_tier', null, () => `Load data tier: ${tier}`),
      kwh('annual.load_kwh', 'Estimated annual site load'),
      kw('annual.peak_kw', 'Estimated peak demand'),
      kwh('annual.critical_kwh', 'Estimated annual critical load'),
    ]);

  const sysClaims = [];
  if (hasPv) {
    sysClaims.push(claimOf('design.pv.kwdc', null, (v) => `Solar array size: ${formatKw(v)} DC`));
    sysClaims.push(kwh('annual.pv_kwh', 'Estimated annual solar production', `PV profile: ${result.labels.pv_source_label}.`));
  }
  if (hasBess) {
    sysClaims.push(kwh('design.bess.kwh_usable', 'Battery usable energy'));
    sysClaims.push(kw('design.bess.kw', 'Battery power'));
  }
  if (hasGenset) sysClaims.push(kw('design.genset.rated_kw', 'Generator rating', PERMIT_AHJ_NOTE));
  sysClaims.push(usd('finance.capex_total_usd', 'Estimated installed cost before incentives'));
  add('recommended_system', 'Recommended system',
    ['The system below is the design that was simulated. It is a screening-level concept, not a stamped design.',
      ...(hasGenset ? ['The generator is treated as emergency-only unless the study states otherwise, and its operation needs air-permit confirmation.'] : [])],
    sysClaims);

  add('resilience', 'Resilience',
    ['Resilience is simulated over a typical weather year. It is an estimate, not a promise of performance in a real outage.',
      survivalCaveat, ...screeningNote],
    [
      claimOf('outage.duration_h', null, (v) => `Outage length evaluated: ${fmtHours(v)}`),
      claimOf('outage.fraction_survived', survivalCaveat, (v) => `Estimated share of simulated outage start times fully served: ${formatPct(v)}`),
      claimOf('outage.goal.min_fraction_survived', null, (v) => `Resilience goal: at least ${formatPct(v)} of start times fully served`),
      claimOf('outage.goal.pass', survivalCaveat, (v) => (v ? 'Result against the goal: meets the goal in this simulation' : 'Result against the goal: does not meet the goal in this simulation')),
      claimOf('outage.worst_survived_h', survivalCaveat, (v) => `Estimated duration served from the worst start time: ${fmtHours(v)}`),
      kwh('outage.unserved_critical_kwh_mean', 'Estimated average unserved critical energy per outage', survivalCaveat),
    ]);

  const econClaims = [
    usd('annual.energy_savings_usd', 'Estimated first-year energy savings'),
    usd('annual.demand_savings_usd', 'Estimated first-year demand-charge savings (upper bound)', DEMAND_UPPER_BOUND_NOTE),
    usd('annual.bill_savings_usd', 'Estimated first-year bill savings'),
    usd('finance.npv_usd', 'Estimated net present value'),
    claimOf('finance.irr', null, (v) => (v == null ? `Estimated internal rate of return: ${LABELS.notApplicable}` : `Estimated internal rate of return: ${formatPct(v)}`)),
    claimOf('finance.simple_payback_years', null, (v) => (v == null ? `Estimated simple payback: ${LABELS.neverWithinHorizon}` : `Estimated simple payback: ${formatYears(v)}`)),
    claimOf('finance.lcoe_usd_per_kwh', null, (v) => (v == null ? `Estimated levelized cost of energy: ${LABELS.notApplicable}` : `Estimated levelized cost of energy: ${fmtUsdPerKwh(v)}`)),
  ];
  if (result.finance.resilience_value?.enabled) {
    econClaims.push(claimOf('finance.resilience_value.npv_usd', 'Resilience value is a separate, user-supplied line and is not part of the net present value above.',
      (v) => (v == null ? `Resilience value: ${LABELS.notAvailable}` : `Estimated resilience value, shown separately: ${formatUsd(v)}`)));
  }
  add('economics', 'Economics',
    ['Economics are estimated from the tariff, capital-cost and finance assumptions listed under Assumptions and sources.',
      'Demand-charge savings assume perfect foresight of each month\'s peak, so they are an upper bound.',
      'Financial figures are not tax advice; a CPA or qualified tax adviser should review them.',
      ...screeningNote],
    econClaims);

  const itc = result.finance.itc;
  const solarElig = Number(itc.solar?.rate) > 0;
  const storElig = Number(itc.storage?.rate) > 0;
  const reasonText = (r) => (r.reasons ?? []).map((c) => ITC_REASON_TEXT[c] ?? c.toLowerCase().replace(/_/g, ' ')).join('; ');
  const incClaims = [];
  const itcClaim = (tech, label, eligible, key) => {
    const node = itc[tech];
    incClaims.push(claimOf(`finance.itc.${tech}.amount_usd`, tech === 'solar' ? `${ITC_ADVISER_CAVEAT} ${SOLAR_ITC_DEADLINE}` : ITC_ADVISER_CAVEAT, (v) =>
      eligible
        ? `Estimated ${label} tax credit, eligible: ${formatUsd(v)} (${formatPct(node.rate)} of the eligible cost)`
        : `${label[0].toUpperCase()}${label.slice(1)} tax credit, not eligible under the dates and attestations entered: ${formatUsd(v)}${reasonText(node) ? ` because ${reasonText(node)}` : ''}`));
  };
  if (hasPv) itcClaim('solar', 'solar', solarElig);
  if (hasBess) itcClaim('storage', 'storage', storElig);
  incClaims.push(usd('finance.itc.total_usd', 'Estimated total tax credit', ITC_ADVISER_CAVEAT));
  const incParas = [
    'Tax-credit eligibility depends on technology, the construction start date, the placed-in-service date and compliance attestations. Confirm with a qualified tax advisor.',
    QUALIFIED_REVIEWERS.tax.statement,
    result.finance.itc.deadline_banner ? SOLAR_ITC_DEADLINE : 'No solar deadline banner applies to the inputs entered; confirm the dates with a qualified tax advisor.',
    assumptions?.itc?.feoc_attested ? FEOC_ATTESTED_NOTE : FEOC_NOT_ATTESTED_NOTE,
  ];
  add('incentives', 'Incentives', incParas, incClaims);

  const em = result.emissions;
  const emClaims = [
    claimOf('emissions.location_based.factor_lb_per_mwh', `Method: ${em.location_based.method_label}.`,
      (v) => `Location-based grid factor used (${em.subregion}, ${em.egrid_edition}): ${fmtLbMwh(v)}`),
    kg('emissions.location_based.before_kg_co2e', 'Location-based electricity emissions before the project', `Method: ${em.location_based.method_label}.`),
    kg('emissions.location_based.after_kg_co2e', 'Location-based electricity emissions with the project', `Method: ${em.location_based.method_label}.`),
  ];
  if (em.avoided.available) {
    emClaims.push(claimOf('emissions.avoided.avoided_kg_co2e', `Method: ${em.avoided.method_label}. A simple estimate; hourly marginal data is planned for a later version.`,
      (v) => `Estimated avoided emissions (non-baseload method): ${formatTonnes(v)} CO2e per year`));
    emClaims.push(kg('emissions.onsite_combustion_kg_co2', 'Estimated on-site generator combustion (year one, including test runs)', 'Subtracted from avoided emissions.'));
    emClaims.push(claimOf('emissions.net_reduction_kg_co2e', `Method: ${em.avoided.method_label}, net of on-site combustion.`,
      (v) => (v == null ? `Estimated net reduction: ${LABELS.notAvailable}` : `Estimated net reduction after on-site combustion: ${formatTonnes(v)} CO2e per year`)));
  } else {
    emClaims.push(claimOf('emissions.avoided.available', 'The average grid factor is never substituted for an avoided-emissions estimate.',
      () => `Estimated avoided emissions: ${LABELS.notAvailable} for this subregion`));
  }
  add('emissions', 'Emissions',
    ['Two methods are reported and labelled separately: location-based (eGRID total output) and estimated avoided (eGRID non-baseload), the latter net of on-site generator combustion.',
      'The location-based figure describes the average grid and is not an avoided-emissions figure.',
      MARKET_BASED_NOTES[em.market_based_note_key] ?? MARKET_BASED_FALLBACK],
    emClaims);

  add('codes_and_standards', 'Codes and standards',
    ['Items to confirm during design: interconnection under IEEE 1547 and the local utility process; the National Electrical Code (NFPA 70) for PV, storage and generator wiring; NFPA 110 for emergency generators; and local fire and building codes.',
      QUALIFIED_REVIEWERS.ahj.statement, QUALIFIED_REVIEWERS.utility.statement, QUALIFIED_REVIEWERS.engineering.statement],
    []);

  if (hasBess) {
    add('bess_fire_safety', 'Battery fire safety and siting',
      [outdoor
        ? 'Outdoor battery siting is assumed. Separation distances, spacing and fire-department access still need confirmation with the authority having jurisdiction.'
        : 'Indoor battery siting is assumed, so a fire-protection cost line is included. Listing to UL 9540 and large-scale fire testing under UL 9540A, and installation per NFPA 855, are expected; the authority having jurisdiction decides.',
        QUALIFIED_REVIEWERS.ahj.statement],
      outdoor ? [] : [usd('finance.capex_total_usd', 'Estimated installed cost before incentives, including the battery fire-protection line')]);
  }

  add('assumptions_and_sources', 'Assumptions and sources',
    ['Every assumption used, with its unit and source, is listed in the assumptions table. Sources marked H are primary and checked; M are secondary; V are unverified.',
      `Load-data tier: ${TIER_TEXT[tier] ?? 'screening-level'}. Solar profile: ${result.labels.pv_source_label}.`],
    []);

  add('next_steps', 'Next steps',
    [ENGINEERING_STUDIES_REQUIRED,
      'Obtain utility interval data if not already used, then request quotes and confirm incentives with a qualified tax advisor.',
      'Engage a licensed professional engineer for design and protection studies, the authority having jurisdiction for permits, and the utility for interconnection.',
      DISCLAIMER],
    []);

  return { disclaimer: DISCLAIMER, sections };
}
