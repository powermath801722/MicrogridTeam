// incentives.js: 48E ITC eligibility and amount, post-OBBBA (solar termination, storage, FEOC, PWA, domestic content).
// Owner: tariff-incentive-analyst (Elena). Contract: app/docs/adr/0002-contracts.md §3.8. REQ-ECO-03, REQ-ECO-04, REQ-NEG-09.
// Rules: docs/07 §7.4 (current as of 2026-12-01). NOT TAX ADVICE: confirm with a qualified tax advisor.
//
// Date-boundary table (ISO strings compared lexicographically; never parsed into Date):
//   | Gate                                   | Line                              | Source        |
//   | Solar termination                      | BOC > 2026-07-04 AND PIS > 2027-12-31 ⇒ 0 | [S26 H][S27 H][S28 H] |
//   | Solar BOC (physical work test)         | BOC ≤ 2026-07-04 ⇒ not terminated; continuity safe harbor PIS ≤ Dec 31 of BOC year + 4 (warn only) | [S26 H][S27 H] |
//   | Storage phase-down                     | BOC ≥ 2034-01-01 ⇒ 0 + 'not modelled; verify' (OI-1) | [S26 H][S28 H] |
//   | FEOC material assistance               | BOC ≥ 2026-01-01 AND not attested ⇒ 0 | [S26 H][S29 M] |
//   | Dates required                         | missing/invalid BOC or PIS ⇒ 0     | REQ-ECO-03 AC6 |
//   | Base rate                              | 6 %; 30 % with PWA or < 1 MWac     | docs/07 [M]; 26 U.S.C. §48E(a)(2) |
//   | Domestic content                       | +10 pp at the 30 % rate; +2 pp at the 6 % rate | 26 U.S.C. §48E(a)(3)(A)(ii) (statute; docs/07 says +10 pp flat, M: CONFLICT flagged) |
//   | Energy community                       | not modelled in v1                 | docs/07 §7.4 |
//   | Elective pay, ≥ 1 MWac, no domestic content | NOT applied (rule unverified: IRS elective-pay FAQ unreachable 2026-12-02); warn ITC_ELECTIVE_PAY_DC_VERIFY | 26 U.S.C. §6417; §48E(d)(3) [V] |
// Pure and deterministic.

import { EngineError } from './errors.js';

export const TAX_DISCLAIMER = 'Not tax advice; confirm with a qualified tax advisor.';
export const FEOC_STORAGE_THRESHOLDS = Object.freeze({ 2026: 0.55, 2027: 0.6, 2028: 0.65, 2029: 0.7, 2030: 0.75 }); // 2030+ = 0.75 [S26 H][S29 M]
const FEOC_PCT_TEXT = Object.freeze({ 2026: '55 %', 2027: '60 %', 2028: '65 %', 2029: '70 %', 2030: '75 %' });
export const FEOC_NOT_VERIFIED_TEXT = 'FEOC compliance attested by the customer; not verified by this study.';

export const ITC_DATES = Object.freeze({
  solar_boc_deadline: '2026-07-04', // construction began on or before ⇒ not terminated [S26 H][S27 H]
  solar_pis_deadline: '2027-12-31', // placed in service on or before ⇒ not terminated [S26 H]
  feoc_boc_from: '2026-01-01', // construction beginning after 2025 [S26 H][S29 M]
  storage_phasedown_boc_from: '2034-01-01', // phase-down begins; schedule not in docs (OI-1) [S26 H][S28 H]
});
export const ITC_RATES = Object.freeze({
  base: 0.06, // §48E(a)(2)(A)(i) / docs/07 [M]
  pwa: 0.3, // §48E(a)(2)(A)(ii): PWA met or max net output < 1 MWac / docs/07 [M]
  domestic_content_at_pwa: 0.1, // §48E(a)(3)(A)(ii)(II)
  domestic_content_at_base: 0.02, // §48E(a)(3)(A)(ii)(I) (docs/07 says +10 pp; conflict flagged)
});
export const ELECTIVE_PAY_DC_VERIFY_TEXT = 'Elective (direct) pay for a facility of 1 MWac or larger can be reduced or denied unless the domestic-content requirement is met (26 U.S.C. §6417 and §48E; IRS elective-pay FAQ). This study has not verified or applied that rule; the ITC is shown at the full rate. Confirm with a qualified tax advisor.';
export const SOLAR_DEADLINE_BANNER = 'Solar ITC: the system must be placed in service by Dec 31, 2027 unless construction began on or before Jul 4, 2026.';

const ISO = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MODULE = 'incentives';

function w(code, severity, message, result_key, tech) {
  const o = { code, severity, module: MODULE, message };
  if (result_key) o.result_key = result_key;
  if (tech) o.tech = tech;
  return o;
}

const yearOf = (iso) => Number(iso.slice(0, 4));
const isIso = (x) => typeof x === 'string' && ISO.test(x);

export function feocThreshold(bocYear) {
  if (bocYear < 2026) return null;
  return bocYear >= 2030 ? 0.75 : FEOC_STORAGE_THRESHOLDS[bocYear];
}

/**
 * ITC rate for one technology (ADR §3.8). Returns every failing gate in `reasons` (codes, fixed order).
 * Extra fields beyond the ADR (own-module additions): reason (human string), applied_deadline, disclaimer.
 */
export function itcRate({ tech, begin_construction, placed_in_service, pwa = false, domestic_content = false, feoc_attested = false, under_1mwac = false, elective_pay = false }) {
  if (tech !== 'solar' && tech !== 'storage') {
    throw new EngineError('BAD_TECH', 'tech', `ITC tech must be 'solar' or 'storage' (got ${String(tech)}).`);
  }
  const label = tech === 'solar' ? 'Solar' : 'Storage';
  const reasons = [];
  const notes = [];
  const warnings = [];
  let applied_deadline = null;
  const deadline_banner = tech === 'solar';

  const missing = begin_construction == null || begin_construction === '' || placed_in_service == null || placed_in_service === '';
  if (missing) {
    reasons.push('MISSING_DATES');
    warnings.push(w('ITC_DATES_REQUIRED', 'warn', `${label} ITC not applied: enter both the begin-construction and placed-in-service dates.`, 'finance.itc'));
    return done(0);
  }
  if (!isIso(begin_construction) || !isIso(placed_in_service)) {
    reasons.push('DATE_INVALID');
    warnings.push(w('ITC_DATE_INVALID', 'warn', `${label} ITC not applied: dates must be YYYY-MM-DD.`, 'finance.itc'));
    return done(0);
  }
  if (placed_in_service < begin_construction) {
    reasons.push('PIS_BEFORE_BOC');
    warnings.push(w('ITC_PIS_BEFORE_BOC', 'warn', `${label} ITC not applied: placed-in-service date is before the begin-construction date.`, 'finance.itc'));
    return done(0);
  }
  const bocYear = yearOf(begin_construction);

  if (tech === 'solar') {
    if (begin_construction > ITC_DATES.solar_boc_deadline) {
      applied_deadline = { date: ITC_DATES.solar_pis_deadline, test: 'placed_in_service_on_or_before', source: 'S26' };
      if (placed_in_service > ITC_DATES.solar_pis_deadline) {
        reasons.push('SOLAR_DEADLINE_MISSED');
        notes.push('construction began after 2026-07-04 and the system is placed in service after 2027-12-31 (OBBBA termination)');
        warnings.push(w('ITC_SOLAR_DEADLINE_MISSED', 'warn', 'Solar ITC deadline missed: construction begins after Jul 4, 2026 and placed in service after Dec 31, 2027, so the solar credit is 0.', 'finance.itc.solar.rate'));
      }
    } else {
      applied_deadline = { date: ITC_DATES.solar_boc_deadline, test: 'begin_construction_on_or_before', source: 'S27' };
      if (placed_in_service > ITC_DATES.solar_pis_deadline) {
        warnings.push(w('ITC_SOLAR_BOC_CONFIRM', 'warn', 'Solar placed in service after 2027 relies on construction having begun by Jul 4, 2026 under the physical work test (IRS Notice 2025-42) and on continuity rules; confirm with a tax advisor.', 'finance.itc.solar.rate'));
        const safeHarborEnd = `${bocYear + 4}-12-31`;
        if (placed_in_service > safeHarborEnd) {
          warnings.push(w('ITC_CONTINUITY_SAFE_HARBOR_EXCEEDED', 'warn', `Placed in service after ${safeHarborEnd}, beyond the ~4-year continuity safe harbor; continuous work must be shown on facts and circumstances.`, 'finance.itc.solar.rate'));
        }
      }
    }
  } else if (begin_construction >= ITC_DATES.storage_phasedown_boc_from) {
    applied_deadline = { date: ITC_DATES.storage_phasedown_boc_from, test: 'phase_down_from_begin_construction', source: 'S26' };
    reasons.push('PHASE_DOWN_NOT_MODELLED');
    notes.push('construction begins in 2034 or later: phase-down schedule not modelled; verify');
    warnings.push(w('ITC_STORAGE_PHASEDOWN_VERIFY', 'warn', 'Storage construction beginning 2034 or later: phase-down schedule not modelled; verify. The ITC is shown as 0.', 'finance.itc.storage.rate'));
  }

  if (begin_construction >= ITC_DATES.feoc_boc_from) {
    if (feoc_attested !== true) {
      reasons.push('FEOC_NOT_ATTESTED');
      notes.push('construction begins 2026 or later without the FEOC (prohibited foreign entity) attestation');
      // Wave-4 Ruth F-14: one warning per technology, distinguishable by message, `tech` and result_key.
      warnings.push(w('ITC_FEOC_REQUIRED', 'warn', `${label} ITC is 0: construction beginning in 2026 or later requires the FEOC material-assistance attestation for ${tech === 'storage' ? `storage (non-PFE cost ratio ≥ ${FEOC_PCT_TEXT[Math.min(bocYear, 2030)]} for ${bocYear})` : 'solar'}.`, `finance.itc.${tech}.rate`, tech));
    } else {
      warnings.push(w('ITC_FEOC_ATTESTED_NOT_VERIFIED', 'info', FEOC_NOT_VERIFIED_TEXT, 'finance.itc'));
    }
  }

  if (reasons.length) return done(0);

  const high = pwa === true || under_1mwac === true;
  let rate = high ? ITC_RATES.pwa : ITC_RATES.base;
  reasons.push(high ? (pwa === true ? 'RATE_30_PWA' : 'RATE_30_UNDER_1MWAC') : 'RATE_6_BASE');
  notes.push(high ? (pwa === true ? '30 % with prevailing wage and apprenticeship' : '30 % (under 1 MWac)') : '6 % base rate (no PWA, 1 MWac or larger)');
  if (domestic_content === true) {
    const add = high ? ITC_RATES.domestic_content_at_pwa : ITC_RATES.domestic_content_at_base;
    rate += add;
    reasons.push(high ? 'DOMESTIC_CONTENT_10PP' : 'DOMESTIC_CONTENT_2PP');
    notes.push(`+${high ? 10 : 2} pp domestic content (customer flag; not verified)`);
    warnings.push(w('ITC_DOMESTIC_CONTENT_VERIFY', 'info', 'Domestic-content bonus applied from the customer flag; the study does not verify the adjusted-percentage test.', 'finance.itc'));
  }
  if (elective_pay === true && under_1mwac !== true && domestic_content !== true) {
    // D3: the elective-pay domestic-content rule could not be verified against the IRS FAQ in this round, so it is
    // NOT applied; the rate stays as computed and this warning asks for tax-advisor confirmation [V].
    warnings.push(w('ITC_ELECTIVE_PAY_DC_VERIFY', 'warn', `${label}: ${ELECTIVE_PAY_DC_VERIFY_TEXT}`, `finance.itc.${tech}.rate`, tech));
  }
  warnings.push(w('ITC_ENERGY_COMMUNITY_NOT_MODELLED', 'info', 'The energy-community bonus is not modelled in v1.', 'finance.itc'));
  return done(rate);

  function done(rate) {
    const eligible = rate > 0;
    const reason = eligible
      ? `${label} ITC ${notes.join('; ')}. ${TAX_DISCLAIMER}`
      : `${label} ITC is 0: ${notes.length ? notes.join('; ') : reasonText(reasons[0])}. ${TAX_DISCLAIMER}`;
    return { rate, eligible, reasons, warnings, deadline_banner, reason, applied_deadline, disclaimer: TAX_DISCLAIMER };
  }
}

/** Plain-text reason for a non-rate ITC reason code (for proposal copy; Claire maps these). Unknown → the code. */
export const ITC_REASON_TEXT = Object.freeze({
  MISSING_DATES: 'begin-construction and placed-in-service dates are required',
  DATE_INVALID: 'dates must be valid YYYY-MM-DD',
  PIS_BEFORE_BOC: 'placed-in-service date is before the begin-construction date',
  NO_BASIS: 'there is no capex for this technology, so there is no credit basis',
  SOLAR_DEADLINE_MISSED: 'construction began after Jul 4, 2026 and the system is placed in service after Dec 31, 2027',
  PHASE_DOWN_NOT_MODELLED: 'storage construction begins in 2034 or later; the phase-down schedule is not modelled',
  FEOC_NOT_ATTESTED: 'construction begins in 2026 or later without the FEOC (prohibited foreign entity) attestation',
  RATE_30_PWA: '30 % with prevailing wage and apprenticeship',
  RATE_30_UNDER_1MWAC: '30 % (facility under 1 MWac)',
  RATE_6_BASE: '6 % base rate (no prevailing wage and apprenticeship, 1 MWac or larger)',
  DOMESTIC_CONTENT_10PP: '+10 percentage points domestic content (customer flag; not verified)',
  DOMESTIC_CONTENT_2PP: '+2 percentage points domestic content (customer flag; not verified)',
});

export function reasonText(code) {
  if (Object.prototype.hasOwnProperty.call(ITC_REASON_TEXT, code)) return ITC_REASON_TEXT[code];
  return code;
}

/**
 * ITC by technology from the capex lines (ADR §3.8). Basis = Σ cost_usd of lines with itc_tech = tech.
 * Lines with itc_tech null (e.g. genset, controls) are excluded: conservative v1 assumption; tax advisor to confirm
 * allocation of shared interconnection/controls costs.
 */
export function computeItc({ capex_lines, itc, pv_kwac, bess_kw, elective_pay }) {
  if (!Array.isArray(capex_lines)) throw new EngineError('TYPE', 'capex_lines', 'capex_lines must be an array.');
  const basis = { solar: 0, storage: 0 };
  for (let i = 0; i < capex_lines.length; i++) {
    const l = capex_lines[i];
    if (l.itc_tech === 'solar' || l.itc_tech === 'storage') {
      if (!Number.isFinite(l.cost_usd)) throw new EngineError('NON_FINITE', `capex_lines.${i}.cost_usd`, 'Capex line cost must be finite.');
      basis[l.itc_tech] += l.cost_usd;
    }
  }
  const flags = {
    begin_construction: itc ? itc.begin_construction : null,
    placed_in_service: itc ? itc.placed_in_service : null,
    pwa: !!(itc && itc.pwa),
    domestic_content: !!(itc && itc.domestic_content),
    feoc_attested: !!(itc && itc.feoc_attested),
    // D3: true for a tax-exempt owner taking §6417 elective pay. Top-level `elective_pay` wins over itc.elective_pay.
    elective_pay: elective_pay === undefined ? !!(itc && itc.elective_pay) : elective_pay === true,
  };
  const warnings = [];
  const out = {};
  for (const tech of ['solar', 'storage']) {
    const size_kwac = tech === 'solar' ? pv_kwac : bess_kw;
    if (basis[tech] <= 0) {
      out[tech] = { basis_usd: 0, rate: 0, amount_usd: 0, reasons: ['NO_BASIS'], eligible: false, reason: `${tech === 'solar' ? 'Solar' : 'Storage'} ITC is 0: ${ITC_REASON_TEXT.NO_BASIS}.`, applied_deadline: null };
      continue;
    }
    const r = itcRate({ tech, ...flags, under_1mwac: Number.isFinite(size_kwac) && size_kwac < 1000 });
    out[tech] = { basis_usd: basis[tech], rate: r.rate, amount_usd: basis[tech] * r.rate, reasons: r.reasons, eligible: r.eligible, reason: r.reason, applied_deadline: r.applied_deadline };
    for (const x of r.warnings) warnings.push(x);
  }
  // F-1 / v1-feedback #1: the banner is independent of the rate. A FEOC block (or missing PWA) can be cured; the Dec 31 2027
  // placed-in-service line cannot, so it is shown whenever solar has a basis and construction began after 2026-07-04, or the
  // begin-construction date is missing/invalid (continuity path not established). BOC on or before 2026-07-04 ⇒ no banner
  // (4-year continuity safe harbor path; ITC_SOLAR_BOC_CONFIRM covers it) [S26 H][S27 H].
  const boc = flags.begin_construction;
  const bocKnown = isIso(boc);
  const deadline_banner = out.solar.basis_usd > 0 && (!bocKnown || boc > ITC_DATES.solar_boc_deadline);
  if (deadline_banner) warnings.push(w('ITC_SOLAR_DEADLINE_BANNER', 'warn', SOLAR_DEADLINE_BANNER, 'finance.itc.deadline_banner'));
  if (out.solar.amount_usd > 0 || out.storage.amount_usd > 0) {
    warnings.push(w('ITC_NOT_TAX_ADVICE', 'info', TAX_DISCLAIMER, 'finance.itc.total_usd'));
  }
  return { solar: out.solar, storage: out.storage, total_usd: out.solar.amount_usd + out.storage.amount_usd, deadline_banner, disclaimer: TAX_DISCLAIMER, warnings };
}
