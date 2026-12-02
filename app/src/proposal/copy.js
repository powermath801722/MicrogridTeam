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
  PERMIT_AHJ_NOTE, ENGINEERING_STUDIES_REQUIRED, ENGINEERING_STUDIES_LIST, GENSET_DEPENDENT_NOTE, GENSET_DEPENDENT_UNKNOWN_NOTE,
  PV_ONLY_OUTAGE_NOTE, NOT_GRID_FORMING_NOTE, TRANSITION_NOTES, BESS_LISTING_NOTE, BESS_OUTDOOR_FIRE_NOTE, BESS_INDOOR_FIRE_NOTE,
  EXPORT_INTERCONNECTION_NOTE, SOLAR_DEADLINE_DENIED, SOLAR_DEADLINE_BINDING, TAX_STATUS_NOTES, PV_PROFILE_MONEY_CAVEAT,
  UPPER_BOUND_PROPAGATES_NOTE, LCOE_LABEL, LCOE_DEFINITION, ITC_RATE_TEXT, WARNING_TEXT, STAMP_PREFIX,
  WARNINGS_HEADING, WARNINGS_INTRO, WARNINGS_EMPTY,
} from '../content/disclaimers.js';
import { LABELS } from '../content/ui.js';
import { scanBanned } from '../content/banned.js';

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
  DATE_INVALID: 'a date was not entered in year-month-day form',
  PIS_BEFORE_BOC: 'the placed-in-service date is before the construction start date',
  NO_BASIS: 'there is no eligible cost for this technology in the design',
});
// Informational codes that appear on eligible results; they explain the rate, never a denial.
const isRateCode = (c) => /^RATE_/.test(c) || /^DOMESTIC_CONTENT_/.test(c);

// Warnings: copy-owned wording per engine code, else the engine message (unless it trips the banned-phrase scan).
export function warningText(w) {
  if (WARNING_TEXT[w.code]) return WARNING_TEXT[w.code];
  const m = typeof w.message === 'string' ? w.message : '';
  if (!m || scanBanned(m).length) return `Engine warning ${w.code}: see the engine log for details.`;
  return m;
}
export const warningItems = (result) => (Array.isArray(result?.warnings) ? result.warnings : [])
  .filter((w) => w && w.severity === 'warn' && typeof w.code === 'string')
  .map((w) => ({ code: w.code, severity: w.severity, module: w.module ?? null, text: warningText(w) }));

/** Cover-stamp lines (array of strings): only for BESS_PACK_PRICE and DEGRADATION_OFF. Empty array otherwise. */
export function coverStampText(result) {
  const present = new Set(warningItems(result).map((w) => w.code));
  return ['BESS_PACK_PRICE', 'DEGRADATION_OFF'].filter((c) => present.has(c)).map((c) => `${STAMP_PREFIX}${WARNING_TEXT[c]}`);
}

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

  const hasGenset = Number(resolveResultKey(result, 'design.genset.rated_kw')) > 0;
  const survivalCaveat = `${SURVIVAL_CAVEATS[result.labels.survival_caveat_key] ?? SURVIVAL_CAVEAT_FALLBACK}${hasGenset ? ` ${GENSET_RELIABILITY_CAVEAT}` : ''}`;
  const joinCav = (...parts) => parts.filter(Boolean).join(' ') || null;
  const demandPositive = Number(result.annual.demand_savings_usd) > 0;
  const upper = demandPositive ? UPPER_BOUND_PROPAGATES_NOTE : null;
  const pvMoney = Number(resolveResultKey(result, 'design.pv.kwdc')) > 0 ? `${PV_PROFILE_MONEY_CAVEAT} ${result.labels.pv_source_label}.` : null;
  const stamp = coverStampText(result);
  const taxStatus = assumptions?.tax_status ?? result.assumptions?.tax_status;
  const gensetDependent = result.outage?.genset_dependent === true;
  const noGenFraction = result.outage?.fraction_survived_without_genset;
  const outdoor = resolveResultKey(result, 'design.bess.siting') !== 'indoor';
  const hasBess = Number(resolveResultKey(result, 'design.bess.kw')) > 0;
  const hasPv = Number(resolveResultKey(result, 'design.pv.kwdc')) > 0;
  const screeningNote = screening ? [SCREENING_BANNER] : [];
  const sections = [];
  const add = (id, heading, paragraphs, claims) => sections.push({ id, heading, paragraphs, claims });

  add('cover', 'Microgrid feasibility study',
    ['An estimated feasibility study for a solar, battery and generator microgrid. Figures are estimates from a simulation of this site, not quotes or commitments.',
      ...(result.site.synthetic ? [SYNTHETIC_NOTE] : []), ...screeningNote, ...stamp],
    []);

  const esClaims = [
    usd('finance.capex_total_usd', 'Estimated installed cost before incentives'),
    usd('annual.bill_savings_usd', 'Estimated first-year utility bill savings',
      joinCav(demandPositive ? DEMAND_UPPER_BOUND_NOTE : null, pvMoney)),
    usd('finance.npv_usd', 'Estimated net present value over the study horizon', joinCav(upper, pvMoney)),
    claimOf('finance.simple_payback_years', joinCav(upper, pvMoney), (v) =>
      v == null ? `Estimated simple payback: ${LABELS.neverWithinHorizon}` : `Estimated simple payback: ${formatYears(v)}`),
  ];
  if (hasBess || hasGenset) {
    esClaims.push(claimOf('outage.fraction_survived', survivalCaveat, (v) =>
      `Estimated share of simulated outage start times in which critical load is served for the full outage: ${formatPct(v)}`));
    if (gensetDependent && typeof noGenFraction === 'number') {
      esClaims.push(claimOf('outage.fraction_survived_without_genset', GENSET_DEPENDENT_NOTE, (v) =>
        `Estimated share of start times fully served if the generator does not run: ${formatPct(v)}`));
    }
  }
  add('executive_summary', 'Executive summary',
    ['This summary gives estimated results from an hourly simulation. Savings and returns depend on the assumptions listed later in this document.',
      ...(gensetDependent ? [noGenFraction == null ? GENSET_DEPENDENT_UNKNOWN_NOTE : GENSET_DEPENDENT_NOTE] : []),
      ...screeningNote, ...stamp, ENGINEERING_STUDIES_REQUIRED],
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

  const resilienceExtras = [];
  if (gensetDependent) resilienceExtras.push(noGenFraction == null ? GENSET_DEPENDENT_UNKNOWN_NOTE : GENSET_DEPENDENT_NOTE);
  if (hasPv && !hasBess && !hasGenset) resilienceExtras.push(PV_ONLY_OUTAGE_NOTE);
  else if (result.outage?.grid_forming === false || resolveResultKey(result, 'design.bess.grid_forming') === false) {
    resilienceExtras.push(hasGenset ? NOT_GRID_FORMING_NOTE : `${NOT_GRID_FORMING_NOTE} ${PV_ONLY_OUTAGE_NOTE}`);
  }
  if (hasBess || hasGenset) resilienceExtras.push(TRANSITION_NOTES[resolveResultKey(result, 'design.transition')] ?? TRANSITION_NOTES.break_before_make);
  const resClaims = [
    claimOf('outage.duration_h', null, (v) => `Outage length evaluated: ${fmtHours(v)}`),
    claimOf('outage.fraction_survived', survivalCaveat, (v) => `Estimated share of simulated outage start times fully served: ${formatPct(v)}`),
  ];
  if (gensetDependent && typeof noGenFraction === 'number') {
    resClaims.push(claimOf('outage.fraction_survived_without_genset', GENSET_DEPENDENT_NOTE, (v) =>
      `Estimated share of start times fully served without the generator (single point of failure): ${formatPct(v)}`));
  }
  add('resilience', 'Resilience',
    ['Resilience is simulated over a typical weather year. It is an estimate, not a promise of performance in a real outage.',
      survivalCaveat, ...resilienceExtras, ...screeningNote],
    [
      ...resClaims,
      claimOf('outage.goal.min_fraction_survived', null, (v) => `Resilience goal: at least ${formatPct(v)} of start times fully served`),
      claimOf('outage.goal.pass', survivalCaveat, (v) => (v ? 'Result against the goal: meets the goal in this simulation' : 'Result against the goal: does not meet the goal in this simulation')),
      claimOf('outage.worst_survived_h', survivalCaveat, (v) => `Estimated duration served from the worst start time: ${fmtHours(v)}`),
      kwh('outage.unserved_critical_kwh_mean', 'Estimated average unserved critical energy per outage', survivalCaveat),
    ]);

  const econClaims = [
    usd('annual.energy_savings_usd', 'Estimated first-year energy savings'),
    usd('annual.demand_savings_usd', 'Estimated first-year demand-charge savings (upper bound)', DEMAND_UPPER_BOUND_NOTE),
    usd('annual.bill_savings_usd', 'Estimated first-year bill savings', joinCav(pvMoney)),
    usd('finance.npv_usd', 'Estimated net present value', joinCav(upper, pvMoney)),
    claimOf('finance.irr', joinCav(upper, pvMoney), (v) => (v == null ? `Estimated internal rate of return: ${LABELS.notApplicable}` : `Estimated internal rate of return: ${formatPct(v)}`)),
    claimOf('finance.simple_payback_years', joinCav(upper, pvMoney), (v) => (v == null ? `Estimated simple payback: ${LABELS.neverWithinHorizon}` : `Estimated simple payback: ${formatYears(v)}`)),
    claimOf('finance.lcoe_usd_per_kwh', LCOE_DEFINITION, (v) => (v == null ? `Estimated ${LCOE_LABEL}: ${LABELS.notApplicable}` : `Estimated ${LCOE_LABEL}: ${fmtUsdPerKwh(v)}`)),
  ];
  if (Number(resolveResultKey(result, 'annual.export_credit_usd')) > 0) {
    econClaims.push(usd('annual.export_credit_usd', 'Estimated first-year export credit', EXPORT_INTERCONNECTION_NOTE));
  }
  if (result.finance.resilience_value?.enabled) {
    econClaims.push(claimOf('finance.resilience_value.npv_usd', 'Resilience value is a separate, user-supplied line and is not part of the net present value above.',
      (v) => (v == null ? `Resilience value: ${LABELS.notAvailable}` : `Estimated resilience value, shown separately: ${formatUsd(v)}`)));
  }
  add('economics', 'Economics',
    ['Economics are estimated from the tariff, capital-cost and finance assumptions listed under Assumptions and sources.',
      'Demand-charge savings assume perfect foresight of each month\'s peak, so they are an upper bound.',
      LCOE_DEFINITION,
      TAX_STATUS_NOTES[taxStatus] ?? TAX_STATUS_NOTES.unstated,
      'Financial figures are not tax advice; a CPA or qualified tax adviser should review them.',
      ...screeningNote, ...stamp],
    econClaims);

  const itc = result.finance.itc;
  const solarElig = Number(itc.solar?.rate) > 0;
  const storElig = Number(itc.storage?.rate) > 0;
  const reasonText = (r) => (r.reasons ?? []).filter((c) => !isRateCode(c)).map((c) => ITC_REASON_TEXT[c] ?? c.toLowerCase().replace(/_/g, ' ')).join('; ');
  const incClaims = [];
  const warnCodes = new Set((Array.isArray(result.warnings) ? result.warnings : []).map((w) => w?.code));
  const solarDenied = (itc.solar?.reasons ?? []).some((c) => c === 'SOLAR_DEADLINE_MISSED' || c === 'DEADLINE_MISSED');
  const solarBinding = !solarDenied && (warnCodes.has('ITC_SOLAR_BOC_CONFIRM') || warnCodes.has('ITC_CONTINUITY_SAFE_HARBOR_EXCEEDED'));
  const solarDeadlineText = solarDenied ? SOLAR_DEADLINE_DENIED : solarBinding ? SOLAR_DEADLINE_BINDING : SOLAR_ITC_DEADLINE;
  const rateText = (r) => (r.reasons ?? []).filter(isRateCode).map((c) => ITC_RATE_TEXT[c]).filter(Boolean).join('; ');
  const itcClaim = (tech, label, eligible) => {
    const node = itc[tech];
    incClaims.push(claimOf(`finance.itc.${tech}.amount_usd`, tech === 'solar' ? `${ITC_ADVISER_CAVEAT} ${solarDeadlineText}` : ITC_ADVISER_CAVEAT, (v) =>
      eligible
        ? `Estimated ${label} tax credit, eligible: ${formatUsd(v)} (${formatPct(node.rate)} of the eligible cost${rateText(node) ? `; ${rateText(node)}` : ''})`
        : `${label[0].toUpperCase()}${label.slice(1)} tax credit, not eligible under the dates and attestations entered: ${formatUsd(v)}${reasonText(node) ? ` because ${reasonText(node)}` : ''}`));
  };
  if (hasPv) itcClaim('solar', 'solar', solarElig);
  if (hasBess) itcClaim('storage', 'storage', storElig);
  incClaims.push(usd('finance.itc.total_usd', 'Estimated total tax credit', ITC_ADVISER_CAVEAT));
  const incParas = [
    'Tax-credit eligibility depends on technology, the construction start date, the placed-in-service date and compliance attestations. Confirm with a qualified tax advisor.',
    QUALIFIED_REVIEWERS.tax.statement,
    ...(hasPv ? [result.finance.itc.deadline_banner ? solarDeadlineText : 'No solar deadline banner applies to the inputs entered; confirm the dates with a qualified tax advisor.'] : []),
    TAX_STATUS_NOTES[taxStatus] ?? TAX_STATUS_NOTES.unstated,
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
    if (resolveResultKey(result, 'emissions.onsite_delta_kg_co2') !== undefined) {
      emClaims.push(kg('emissions.onsite_before_kg_co2', 'Estimated on-site generator combustion before the project (year one, including test runs)', 'Baseline for the change below.'));
      emClaims.push(kg('emissions.onsite_after_kg_co2', 'Estimated on-site generator combustion with the project (year one, including test runs)'));
      emClaims.push(kg('emissions.onsite_delta_kg_co2', 'Estimated change in on-site generator combustion', 'Only this change is subtracted from avoided emissions.'));
    } else {
      emClaims.push(kg('emissions.onsite_combustion_kg_co2', 'Estimated on-site generator combustion (year one, including test runs)', 'Subtracted from avoided emissions.'));
    }
    emClaims.push(claimOf('emissions.net_reduction_kg_co2e', `Method: ${em.avoided.method_label}, net of the change in on-site combustion.`,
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
      QUALIFIED_REVIEWERS.ahj.statement,
      ...(hasGenset ? [QUALIFIED_REVIEWERS.air.statement] : []),
      QUALIFIED_REVIEWERS.utility.statement,
      ...(hasPv || hasBess ? [EXPORT_INTERCONNECTION_NOTE] : []),
      QUALIFIED_REVIEWERS.engineering.statement, ENGINEERING_STUDIES_LIST],
    []);

  if (hasBess) {
    add('bess_fire_safety', 'Battery fire safety and siting',
      [outdoor ? BESS_OUTDOOR_FIRE_NOTE : BESS_INDOOR_FIRE_NOTE, BESS_LISTING_NOTE,
        QUALIFIED_REVIEWERS.ahj.statement],
      outdoor ? [] : [usd('finance.capex_total_usd', 'Estimated installed cost before incentives, including the battery fire-protection line')]);
  }

  add('assumptions_and_sources', 'Assumptions and sources',
    ['Every assumption used, with its unit and source, is listed in the assumptions table. Sources marked H are primary and checked; M are secondary; V are unverified.',
      `Load-data tier: ${TIER_TEXT[tier] ?? 'screening-level'}. Solar profile: ${result.labels.pv_source_label}.`],
    []);

  add('next_steps', 'Next steps',
    [ENGINEERING_STUDIES_REQUIRED, ENGINEERING_STUDIES_LIST,
      'Obtain utility interval data if not already used, then request quotes and confirm incentives with a qualified tax advisor.',
      'Engage a licensed professional engineer for design and protection studies, the authority having jurisdiction for permits, and the utility for interconnection.',
      DISCLAIMER],
    []);

  const warnings = { heading: WARNINGS_HEADING, intro: WARNINGS_INTRO, empty: WARNINGS_EMPTY, items: warningItems(result) };
  return { disclaimer: DISCLAIMER, sections, warnings, coverStamp: stamp };
}
