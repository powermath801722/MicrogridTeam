// Proposal copy builder (owner: proposal-copywriter). ADR 0002 section 7. REQ-PRO-01, REQ-PRO-04, REQ-ECO-08.
// Pure and deterministic: no LLM, no network, no Date. Prose lives in `paragraphs` (no engine numbers);
// every number lives in a `claims[]` entry whose text is built from format.js applied to resolveResultKey(result, resultKey).
import {
  formatUsd, formatPct, formatYears, formatTonnes, formatKw, formatKwh, resolveResultKey,
} from './format.js';
import {
  DISCLAIMER as DISCLAIMER_TEXT, QUALIFIED_REVIEWERS, SCREENING_BANNER, DEMAND_UPPER_BOUND_NOTE,
  SURVIVAL_CAVEATS, SURVIVAL_CAVEAT_FALLBACK, GENSET_RELIABILITY_CAVEAT, MARKET_BASED_NOTES, MARKET_BASED_FALLBACK,
  ITC_ADVISER_CAVEAT, SOLAR_ITC_DEADLINE, FEOC_NOT_ATTESTED_NOTE, FEOC_ATTESTED_NOTE,
  PERMIT_AHJ_NOTE, GENSET_DEPENDENT_NOTE, GENSET_DEPENDENT_UNKNOWN_NOTE,
  PV_ONLY_OUTAGE_NOTE, NOT_GRID_FORMING_NOTE, TRANSITION_NOTES, BESS_LISTING_NOTE, BESS_OUTDOOR_FIRE_NOTE, BESS_INDOOR_FIRE_NOTE,
  EXPORT_INTERCONNECTION_NOTE, SOLAR_DEADLINE_DENIED, SOLAR_DEADLINE_BINDING, TAX_STATUS_NOTES, PV_PROFILE_MONEY_CAVEAT,
  UPPER_BOUND_PROPAGATES_NOTE, LCOE_LABEL, LCOE_DEFINITION, ITC_RATE_TEXT, WARNING_TEXT, STAMP_PREFIX,
  WARNINGS_HEADING, WARNINGS_INTRO, WARNINGS_EMPTY, PAYBACK_NO_OUTLAY, NET_REDUCTION_BASIS, SALVAGE_LEAD, SALVAGE_CAVEAT,
  GENSET_REMOVED_LEAD, TANK_WARNING_CODE, SOLAR_DEADLINE_AFTER_BOC, COST_BASIS_LABEL, COST_BASIS_NOTE, BASIS_PROPOSED, BASIS_ENGINE, NPV_ENGINE_REFERENCE_LEAD, DATA_TIER_TEXT, DATA_TIER_FALLBACK, EXEC_SURVIVAL_POINTER,
  ENGINEERING_STUDIES, OUTAGE_CAP_SUFFIX,
  ITC_TAX_BASIS_CAVEAT, MACRS_CLASSES_NOTE, INTERCONNECTION_NOT_INCLUDED_NOTE, BASIS_PROPOSED_SHORT, BASIS_ENGINE_SHORT, SPINNING_RESERVE_NOTE,
} from '../content/disclaimers.js';
import { LABELS } from '../content/ui.js';
import { scanBanned } from '../content/banned.js';
import { ITC_DATES } from '../engine/incentives.js';
import { MAX_OUTAGE_H } from '../engine/outage.js';

export const SECTION_IDS = ['cover', 'executive_summary', 'site_and_load', 'recommended_system', 'resilience', 'economics',
  'incentives', 'emissions', 'codes_and_standards', 'bess_fire_safety', 'assumptions_and_sources', 'next_steps'];
export const DISCLAIMER = DISCLAIMER_TEXT;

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
export function buildProposalCopy(result, assumptions, opts) {
  const cf = opts?.customerFinance?.basis === 'proposed_price' ? opts.customerFinance : null;
  const tier = result.labels.load_tier;
  const screening = result.labels.screening === true;
  const baseTier = DATA_TIER_TEXT[tier] ?? DATA_TIER_FALLBACK;
  const srcLabel = result.labels?.load_source_label ?? result.site?.load?.source_label;
  const hasSrc = typeof srcLabel === 'string' && srcLabel.trim() !== '';
  const dataTier = tier === 'modelled'
    ? {
      label: hasSrc && /NREL/i.test(srcLabel) ? 'modelled (public NREL data)' : 'modelled (public or simulated data)',
      note: hasSrc ? `${baseTier.note} Load source: ${srcLabel.trim()}.` : baseTier.note,
    }
    : baseTier;
  const screeningLine = screening || result.site?.synthetic ? SCREENING_BANNER : null;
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
  const present = new Set(warningItems(result).map((w) => w.code));
  const warnCav = (...codes) => joinCav(...codes.filter((c) => present.has(c)).map((c) => WARNING_TEXT[c]));
  const capexCav = warnCav('BENCHMARK_STALE', 'BENCHMARK_AGE_UNCHECKED', 'PV_PRICE_BELOW_FLOOR', 'BESS_FIRE_SCOPE_IN_QUOTE', 'ISOLATION_DEVICE_IN_CONTROLS', 'BESS_PACK_PRICE');
  const salvageUsd = Number(resolveResultKey(result, 'finance.salvage_usd'));
  const salvagePositive = salvageUsd > 0;
  const npvCav = joinCav(upper, pvMoney, warnCav('BESS_SALVAGE_CREDIT'), salvagePositive && !present.has('BESS_SALVAGE_CREDIT') ? SALVAGE_CAVEAT : null);
  const paybackText = (v) => (v == null
    ? `Estimated simple payback: ${result.finance.payback_note === 'no_outlay' ? PAYBACK_NO_OUTLAY : LABELS.neverWithinHorizon}`
    : `Estimated simple payback: ${formatYears(v)}`);
  const costLabel = COST_BASIS_LABEL; // unchanged: the engine cost basis still drives the reference NPV
  const basis = cf ? BASIS_PROPOSED : BASIS_ENGINE;
  // Headline claims: at the proposed price when customerFinance is given (values come only from that object), else the engine cost basis.
  const headNpv = cf
    ? (lead) => claimOf('customer_finance.npv_usd', npvCav, () => `${lead} ${basis}: ${formatUsd(cf.npv_usd)}`)
    : (lead) => claimOf('finance.npv_usd', npvCav, (v) => `${lead} ${basis}: ${formatUsd(v)}`);
  const headIrr = cf
    ? () => claimOf('customer_finance.irr', joinCav(upper, pvMoney), () => `Estimated internal rate of return ${basis}: ${cf.irr == null ? LABELS.notApplicable : formatPct(cf.irr)}`)
    : () => claimOf('finance.irr', joinCav(upper, pvMoney), (v) => `Estimated internal rate of return ${basis}: ${v == null ? LABELS.notApplicable : formatPct(v)}`);
  const headPayback = cf
    ? () => claimOf('customer_finance.simple_payback_years', joinCav(upper, pvMoney), () => `Estimated simple payback ${basis}: ${cf.simple_payback_years != null
      ? formatYears(cf.simple_payback_years)
      : (Number(cf.capex_total_usd) <= 0 ? PAYBACK_NO_OUTLAY : LABELS.neverWithinHorizon)}`)
    : () => claimOf('finance.simple_payback_years', joinCav(upper, pvMoney), (v) => paybackText(v).replace('simple payback:', `simple payback ${basis}:`));
  const discText = (v, noOutlay) => `Estimated discounted payback ${basis}: ${v != null && !(Number(v) <= 0 && noOutlay) ? formatYears(v) : (noOutlay ? PAYBACK_NO_OUTLAY : LABELS.neverWithinHorizon)}`;
  const headDiscPayback = cf && cf.discounted_payback_years !== undefined
    ? () => claimOf('customer_finance.discounted_payback_years', joinCav(upper, pvMoney), () => discText(cf.discounted_payback_years, Number(cf.capex_total_usd) <= 0))
    : () => claimOf('finance.discounted_payback_years', joinCav(upper, pvMoney), (v) => discText(v, result.finance.payback_note === 'no_outlay'));
  const icLine = (result.finance.capex_lines ?? []).find((l) => l && l.id === 'interconnection');
  const icZero = icLine ? Number(icLine.cost_usd) === 0 : false;
  const spinFrac = Number(result.labels?.spinning_reserve_fraction);
  const spinClaim = spinFrac > 0 ? [claimOf('labels.spinning_reserve_fraction', null, () => SPINNING_RESERVE_NOTE(formatPct(spinFrac)))] : [];
  const taxStatus = assumptions?.tax_status ?? result.assumptions?.tax_status;
  const gensetDependent = result.outage?.genset_dependent === true;
  const noGenFraction = result.outage?.fraction_survived_without_genset;
  const n1Shown = hasGenset && typeof noGenFraction === 'number';
  const outdoor = resolveResultKey(result, 'design.bess.siting') !== 'indoor';
  const hasBess = Number(resolveResultKey(result, 'design.bess.kw')) > 0;
  const hasPv = Number(resolveResultKey(result, 'design.pv.kwdc')) > 0;
  const sections = [];
  const add = (id, heading, paragraphs, claims) => sections.push({ id, heading, paragraphs, claims });

  add('cover', 'Microgrid feasibility study',
    ['An estimated feasibility study for a solar, battery and generator microgrid. Figures are estimates from a simulation of this site, not quotes or commitments.',
      ...stamp],
    []);

  const esClaims = [
    usd('finance.capex_total_usd', costLabel, capexCav),
    usd('annual.bill_savings_usd', 'Estimated first-year utility bill savings',
      joinCav(demandPositive ? DEMAND_UPPER_BOUND_NOTE : null, pvMoney)),
    headNpv('Estimated net present value over the study horizon'),
    headPayback(),
  ];
  if (hasBess || hasGenset) {
    esClaims.push(claimOf('outage.fraction_survived', EXEC_SURVIVAL_POINTER, (v) =>
      `Estimated share of simulated outage start times in which critical load is served for the full outage: ${formatPct(v)}`));
    if (n1Shown) {
      esClaims.push(claimOf('outage.fraction_survived_without_genset', joinCav(gensetDependent ? GENSET_DEPENDENT_NOTE : null, EXEC_SURVIVAL_POINTER), (v) =>
        `Estimated share of start times fully served if the generator does not run (single-failure check): ${formatPct(v)}`));
    }
  }
  add('executive_summary', 'Executive summary',
    ['This summary gives estimated results from an hourly simulation. Savings and returns depend on the assumptions listed later in this document.',
      ...(gensetDependent ? [noGenFraction == null ? GENSET_DEPENDENT_UNKNOWN_NOTE : GENSET_DEPENDENT_NOTE] : []),
      ...stamp],
    esClaims);

  add('site_and_load', 'Site and load data',
    [...(screening ? ['Obtain utility interval data before relying on any peak, savings or resilience figure.'] : []),
      'Critical load is the part of the site that must stay powered in an outage; only critical load is served while islanded.'],
    [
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
  if (hasGenset) sysClaims.push(kw('design.genset.rated_kw', 'Generator rating', joinCav(PERMIT_AHJ_NOTE, warnCav(TANK_WARNING_CODE))));
  if (present.has('EXISTING_GENSET_REMOVED')) {
    sysClaims.push(claimOf('design.genset.rated_kw', warnCav('EXISTING_GENSET_REMOVED'), (v) => `${GENSET_REMOVED_LEAD}: ${formatKw(v)}`));
  }
  sysClaims.push(usd('finance.capex_total_usd', costLabel, capexCav));
  add('recommended_system', 'Recommended system',
    ['The system below is the design that was simulated. It is a screening-level concept, not a stamped design.',
      COST_BASIS_NOTE,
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
    claimOf('outage.fraction_survived', null, (v) => `Estimated share of simulated outage start times fully served: ${formatPct(v)}`),
  ];
  if (n1Shown) {
    resClaims.push(claimOf('outage.fraction_survived_without_genset', null, (v) =>
      `Estimated share of start times fully served without the generator (single-failure check)${gensetDependent ? ', a single point of failure' : ''}: ${formatPct(v)}`));
  }
  add('resilience', 'Resilience',
    ['Resilience is estimated by simulating an outage that starts at each hour of the year.',
      ...resilienceExtras, ...(present.has('GENSET_SINGLE_POINT_OF_FAILURE') && !gensetDependent ? [WARNING_TEXT.GENSET_SINGLE_POINT_OF_FAILURE] : []),
      ...(present.has('EXISTING_GENSET_REMOVED') ? [WARNING_TEXT.EXISTING_GENSET_REMOVED] : [])],
    [
      ...resClaims,
      ...spinClaim,
      claimOf('outage.goal.min_fraction_survived', null, (v) => `Resilience goal: at least ${formatPct(v)} of start times fully served`),
      claimOf('outage.goal.pass', null, (v) => (v ? 'Result against the goal: meets the goal in this simulation' : 'Result against the goal: does not meet the goal in this simulation')),
      claimOf('outage.worst_survived_h', null, (v) => (v >= MAX_OUTAGE_H
        ? `Estimated duration served from the worst start time: at least ${fmtHours(MAX_OUTAGE_H)} ${OUTAGE_CAP_SUFFIX}`
        : `Estimated duration served from the worst start time: ${fmtHours(v)}`)),
      kwh('outage.unserved_critical_kwh_mean', 'Estimated average unserved critical energy per outage'),
    ]);

  const econClaims = [
    usd('annual.energy_savings_usd', 'Estimated first-year energy savings'),
    usd('annual.demand_savings_usd', 'Estimated first-year demand-charge savings (upper bound)', DEMAND_UPPER_BOUND_NOTE),
    usd('annual.bill_savings_usd', 'Estimated first-year bill savings', joinCav(demandPositive ? DEMAND_UPPER_BOUND_NOTE : null, pvMoney)),
    headNpv('Estimated net present value'),
    ...(cf ? [claimOf('finance.npv_usd', npvCav, (v) => `${NPV_ENGINE_REFERENCE_LEAD}: ${formatUsd(v)}`)] : []),
    headIrr(),
    headPayback(),
    headDiscPayback(),
    claimOf('finance.lcoe_usd_per_kwh', LCOE_DEFINITION, (v) => (v == null ? `Estimated ${LCOE_LABEL}: ${LABELS.notApplicable}` : `Estimated ${LCOE_LABEL}: ${fmtUsdPerKwh(v)}`)),
  ];
  if (salvagePositive) {
    econClaims.push(claimOf('finance.salvage_usd', joinCav(SALVAGE_CAVEAT, warnCav('BESS_SALVAGE_CREDIT')), (v) => `${SALVAGE_LEAD}: ${formatUsd(v)}`));
  }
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
      ...(capexCav ? [`Capital-cost caution: ${capexCav}`] : []),
      ...(icZero ? [INTERCONNECTION_NOT_INCLUDED_NOTE] : []),
      ...stamp],
    econClaims);

  const itc = result.finance.itc;
  const solarElig = Number(itc.solar?.rate) > 0;
  const storElig = Number(itc.storage?.rate) > 0;
  const reasonText = (r) => (r.reasons ?? []).filter((c) => !isRateCode(c)).map((c) => ITC_REASON_TEXT[c] ?? c.toLowerCase().replace(/_/g, ' ')).join('; ');
  const incClaims = [];
  const warnCodes = new Set((Array.isArray(result.warnings) ? result.warnings : []).map((w) => w?.code));
  const solarDenied = (itc.solar?.reasons ?? []).some((c) => c === 'SOLAR_DEADLINE_MISSED' || c === 'DEADLINE_MISSED');
  const solarBinding = !solarDenied && (warnCodes.has('ITC_SOLAR_BOC_CONFIRM') || warnCodes.has('ITC_CONTINUITY_SAFE_HARBOR_EXCEEDED'));
  const boc = assumptions?.itc?.begin_construction;
  const bocAfterCutoff = typeof boc === 'string' && boc > ITC_DATES.solar_boc_deadline;
  // One fact feeds both the solar claim caveat and the Incentives paragraph (v1-feedback #1).
  const solarDeadlineText = solarDenied ? SOLAR_DEADLINE_DENIED : solarBinding ? SOLAR_DEADLINE_BINDING : bocAfterCutoff ? SOLAR_DEADLINE_AFTER_BOC : SOLAR_ITC_DEADLINE;
  const rateText = (r) => (r.reasons ?? []).filter(isRateCode).map((c) => ITC_RATE_TEXT[c]).filter(Boolean).join('; ');
  const cfTech = (tech) => (Array.isArray(cf?.itc_by_tech) ? cf.itc_by_tech.find((x) => x && x.tech === tech) : null);
  const itcClaim = (tech, label, eligible) => {
    const node = itc[tech];
    const at = cfTech(tech); // v3.1: per-technology amounts at the proposed price come only from customerFinance.itc_by_tech
    const cav = joinCav(tech === 'solar' ? `${ITC_ADVISER_CAVEAT} ${solarDeadlineText}` : ITC_ADVISER_CAVEAT, at ? ITC_TAX_BASIS_CAVEAT : null, warnCav('ITC_ELECTIVE_PAY_DC_VERIFY'));
    const amount = at ? at.itc_usd : undefined;
    const itcBasisShort = at ? BASIS_PROPOSED_SHORT : BASIS_ENGINE_SHORT;
    const rateTxt = at ? formatPct(at.rate) : formatPct(node.rate);
    const key = at ? `customer_finance.itc_by_tech.${tech}.itc_usd` : `finance.itc.${tech}.amount_usd`;
    incClaims.push(claimOf(key, cav, (v0) => {
      const v = at ? amount : v0;
      return eligible
        ? `Estimated ${label} tax credit, eligible: ${formatUsd(v)} ${itcBasisShort} (${rateTxt} of the eligible cost${at ? ` basis of ${formatUsd(at.basis_usd)}` : ''}${rateText(node) ? `; ${rateText(node)}` : ''})`
        : `${label[0].toUpperCase()}${label.slice(1)} tax credit, not eligible under the dates and attestations entered: ${formatUsd(v)} ${itcBasisShort}${reasonText(node) ? ` because ${reasonText(node)}` : ''}`;
    }));
  };
  if (hasPv) itcClaim('solar', 'solar', solarElig);
  if (hasBess) itcClaim('storage', 'storage', storElig);
  if (cf && cf.itc_usd !== undefined) {
    incClaims.push(claimOf('customer_finance.itc_usd', joinCav(ITC_ADVISER_CAVEAT, ITC_TAX_BASIS_CAVEAT, warnCav('ITC_ELECTIVE_PAY_DC_VERIFY')), () => `Estimated total tax credit ${BASIS_PROPOSED_SHORT}: ${formatUsd(cf.itc_usd)}`));
  } else {
    incClaims.push(claimOf('finance.itc.total_usd', joinCav(ITC_ADVISER_CAVEAT, warnCav('ITC_ELECTIVE_PAY_DC_VERIFY')), (v) => `Estimated total tax credit ${BASIS_ENGINE_SHORT}: ${formatUsd(v)}`));
  }
  const macrsClasses = Array.isArray(cf?.macrs_classes) ? cf.macrs_classes : (Array.isArray(result.finance.macrs_classes) ? result.finance.macrs_classes : null);
  const macrsEnergy = macrsClasses?.find((c) => c && c.class === 'energy');
  const macrsOther = macrsClasses?.find((c) => c && c.class === 'non_energy');
  const macrsText = macrsEnergy && macrsOther ? MACRS_CLASSES_NOTE(macrsEnergy.years, macrsOther.years) : null;
  const incParas = [
    'Tax-credit eligibility depends on technology, the construction start date, the placed-in-service date and compliance attestations. Confirm with a qualified tax advisor.',
    QUALIFIED_REVIEWERS.tax.statement,
    ...(hasPv ? [solarDeadlineText] : []),
    TAX_STATUS_NOTES[taxStatus] ?? TAX_STATUS_NOTES.unstated,
    assumptions?.itc?.feoc_attested ? FEOC_ATTESTED_NOTE : FEOC_NOT_ATTESTED_NOTE,
    ...(macrsText ? [macrsText] : []),
    ...(present.has('ITC_ELECTIVE_PAY_DC_VERIFY') ? [WARNING_TEXT.ITC_ELECTIVE_PAY_DC_VERIFY] : []),
  ];
  add('incentives', 'Incentives', incParas, incClaims);

  const em = result.emissions;
  const emClaims = [
    claimOf('emissions.location_based.factor_lb_per_mwh', `Method: ${em.location_based.method_label}.`,
      (v) => `Location-based grid factor used (${em.subregion}, ${em.egrid_edition}): ${fmtLbMwh(v)}`),
    kg('emissions.location_based.before_kg_co2e', 'Location-based electricity emissions before the project', `Method: ${em.location_based.method_label}.`),
    kg('emissions.location_based.after_kg_co2e', 'Location-based electricity emissions with the project', `Method: ${em.location_based.method_label}.`),
  ];
  // v1-feedback #14: all three methods are emitted (location-based, avoided non-baseload, on-site change). The average grid factor is never substituted for avoided.
  if (em.avoided.available) {
    emClaims.push(claimOf('emissions.avoided.factor_lb_per_mwh', `Method: ${em.avoided.method_label}.`,
      (v) => `Non-baseload grid factor used (${em.subregion}, ${em.egrid_edition}): ${fmtLbMwh(v)}`));
    emClaims.push(claimOf('emissions.avoided.avoided_kg_co2e', `Method: ${em.avoided.method_label}. A simple estimate; hourly marginal data is planned for a later version.`,
      (v) => `Estimated avoided emissions (non-baseload method): ${formatTonnes(v)} CO2e per year`));
  } else {
    emClaims.push(claimOf('emissions.avoided.available', 'The average grid factor is never substituted for an avoided-emissions estimate.',
      () => `Estimated avoided emissions: ${LABELS.notAvailable} for this subregion`));
  }
  if (resolveResultKey(result, 'emissions.onsite_delta_kg_co2') !== undefined) {
    emClaims.push(kg('emissions.onsite_before_kg_co2', 'Estimated on-site generator combustion before the project (year one, including test runs)', 'Baseline for the change below.'));
    emClaims.push(kg('emissions.onsite_after_kg_co2', 'Estimated on-site generator combustion with the project (year one, including test runs)'));
    emClaims.push(kg('emissions.onsite_delta_kg_co2', 'Estimated change in on-site generator combustion', em.avoided.available ? 'Only this change is subtracted from avoided emissions.' : null));
  } else if (resolveResultKey(result, 'emissions.onsite_combustion_kg_co2') !== undefined) {
    emClaims.push(kg('emissions.onsite_combustion_kg_co2', 'Estimated on-site generator combustion (year one, including test runs)', em.avoided.available ? 'Subtracted from avoided emissions.' : null));
  }
  if (em.avoided.available) {
    emClaims.push(claimOf('emissions.net_reduction_kg_co2e', `Method: ${em.avoided.method_label}, ${NET_REDUCTION_BASIS}.`,
      (v) => (v == null ? `Estimated net reduction: ${LABELS.notAvailable}` : `Estimated net reduction, ${NET_REDUCTION_BASIS}: ${formatTonnes(v)} CO2e per year`)));
  }
  add('emissions', 'Emissions',
    ['Three figures are reported and labelled separately: location-based (eGRID total output), estimated avoided (eGRID non-baseload), and the change in on-site generator combustion, which is netted against the avoided figure.',
      'The location-based figure describes the average grid and is not an avoided-emissions figure.',
      MARKET_BASED_NOTES[em.market_based_note_key] ?? MARKET_BASED_FALLBACK],
    emClaims);

  add('codes_and_standards', 'Codes and standards',
    ['Items to confirm during design: interconnection under IEEE 1547 and the local utility process; the National Electrical Code (NFPA 70) for PV, storage and generator wiring; NFPA 110 for emergency generators; and local fire and building codes.',
      QUALIFIED_REVIEWERS.ahj.statement,
      ...(hasGenset ? [QUALIFIED_REVIEWERS.air.statement] : []),
      ...(present.has(TANK_WARNING_CODE) ? [WARNING_TEXT[TANK_WARNING_CODE]] : []),
      ...(present.has('ISOLATION_DEVICE_IN_CONTROLS') ? [WARNING_TEXT.ISOLATION_DEVICE_IN_CONTROLS] : []),
      QUALIFIED_REVIEWERS.utility.statement,
      ...(hasPv || hasBess ? [EXPORT_INTERCONNECTION_NOTE] : []),
      QUALIFIED_REVIEWERS.engineering.statement],
    []);

  if (hasBess) {
    add('bess_fire_safety', 'Battery fire safety and siting',
      [outdoor ? BESS_OUTDOOR_FIRE_NOTE : BESS_INDOOR_FIRE_NOTE, BESS_LISTING_NOTE,
        ...(present.has('BESS_FIRE_SCOPE_IN_QUOTE') ? [WARNING_TEXT.BESS_FIRE_SCOPE_IN_QUOTE] : []),
        QUALIFIED_REVIEWERS.ahj.statement],
      outdoor ? [] : [usd('finance.capex_total_usd', `${costLabel}, including the battery fire-protection line`, capexCav)]);
  }

  add('assumptions_and_sources', 'Assumptions and sources',
    ['Every assumption used, with its unit and source, is listed in the assumptions table. Sources marked H are primary and checked; M are secondary; V are unverified.',
      ...(hasPv ? [`Solar profile: ${result.labels.pv_source_label}.`] : [])],
    []);

  add('next_steps', 'Next steps',
    ['Obtain utility interval data if not already used, then request quotes and confirm incentives with a qualified tax advisor.',
      'Engage a licensed professional engineer for design and protection studies, the authority having jurisdiction for permits, and the utility for interconnection.',
      DISCLAIMER],
    []);

  const warnings = { heading: WARNINGS_HEADING, intro: WARNINGS_INTRO, empty: WARNINGS_EMPTY, items: warningItems(result) };
  // Contract fields rendered once by the proposal view (v1-feedback #1, 4, 7, 8, 9, 10); none of them is repeated in paragraphs or claims.
  const sectionCaveats = { resilience: survivalCaveat };
  const engineeringStudies = ENGINEERING_STUDIES.map((x) => ({ title: x.title, text: x.text }));
  return {
    disclaimer: DISCLAIMER, sections, warnings, coverStamp: stamp,
    dataTier: { label: dataTier.label, note: dataTier.note },
    screeningLine, sectionCaveats, engineeringStudies, costBasisNote: COST_BASIS_NOTE,
  };
}
