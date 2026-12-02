// Disclaimers and qualified-reviewer statements (owner: proposal-copywriter).
// Wording is plain text only (rendered as React text nodes; never HTML).
// Basis: REQ-PRO-04 (exact disclaimer), REQ-ECO-04 AC2 (FEOC), REQ-ASK-05, team rule 7.

/** Exact REQ-PRO-04 string. Printed on the cover/summary and the footer of every printed page. */
export const DISCLAIMER =
  'This is a budgetary feasibility estimate. It is not tax, legal or engineering advice. ' +
  'Incentive eligibility must be confirmed by a qualified tax advisor; engineering design, ' +
  'protection studies, structural review and utility interconnection approval are still required.';

/** Who must sign off on each kind of statement. */
export const QUALIFIED_REVIEWERS = Object.freeze({
  tax: {
    id: 'tax',
    reviewer: 'a CPA or qualified tax adviser',
    covers: 'Tax credit eligibility, depreciation, bonus depreciation and the after-tax cash flow.',
    statement:
      'Incentive and depreciation statements are estimates, not tax or legal advice. ' +
      'Confirm eligibility and amounts with a CPA or qualified tax adviser before relying on them.',
  },
  engineering: {
    id: 'engineering',
    reviewer: 'a licensed professional engineer (PE)',
    covers: 'Electrical, structural and protection design; generator, battery and PV sizing; arc-flash and short-circuit studies.',
    statement:
      'Sizing and simulation results are screening-level estimates, not engineering advice. ' +
      'A licensed professional engineer must complete and stamp the design before construction.',
  },
  ahj: {
    id: 'ahj',
    reviewer: 'the authority having jurisdiction (AHJ)',
    covers: 'Permits, fire-code siting of battery storage, generator air permits and operating limits, inspection.',
    statement:
      'Code, permit and fire-safety statements are not a code-compliance determination. ' +
      'Confirm requirements with the authority having jurisdiction (AHJ) before design is fixed.',
  },
  utility: {
    id: 'utility',
    reviewer: 'the local electric utility',
    covers: 'Interconnection approval, export limits, tariff applicability and any islanding or transfer requirements.',
    statement:
      'Interconnection, export and tariff assumptions are not utility approvals. ' +
      'Confirm them with the local electric utility through its interconnection process.',
  },
});

/** Short list used in UI footers: "Not tax, legal or engineering advice." */
export const NOT_ADVICE_SHORT = 'Not tax, legal or engineering advice.';

export const NOT_ADVICE_LONG =
  'This tool and its proposal are not tax, legal or engineering advice. ' +
  'Qualified reviewers are named for each topic: a CPA or tax adviser for incentives, ' +
  'a licensed PE for design, the AHJ for codes and permits, and the utility for interconnection.';

export const FEOC_ATTESTED_NOTE =
  'FEOC compliance attested by the customer; not verified by this study';

export const FEOC_NOT_ATTESTED_NOTE =
  'FEOC compliance has not been attested, so no tax credit is applied for construction that begins in 2026 or later. ' +
  'This study cannot verify supply-chain compliance.';

export const QA_DISCLAIMER =
  'Answers come only from the project documents and may be incomplete; not legal, tax or engineering advice.';

export const SYNTHETIC_NOTE = 'Synthetic sample, not a real facility.';

export const SCREENING_BANNER =
  'Screening estimate: the load data for this site is not utility interval data, so every figure here is for early screening only.';

export const DEMAND_UPPER_BOUND_NOTE =
  'Upper bound: assumes the battery knows each month\'s peak in advance (perfect foresight). Real savings will usually be lower.';

export const SURVIVAL_CAVEATS = Object.freeze({
  tmy_deterministic_no_genset_failures:
    'Simulated over a typical weather year; an estimate, not a promise of performance in a real outage. Extreme weather is not represented, ' +
    'and generator fail-to-start and fail-to-run events are not modelled, so real survival can be lower.',
});
export const SURVIVAL_CAVEAT_FALLBACK =
  'Simulated over a typical weather year; an estimate, not a promise of performance.';

export const GENSET_RELIABILITY_CAVEAT =
  'Generators can fail to start or fail to run. That reliability risk is not included in these results, ' +
  'so an outage with a generator may end sooner than simulated.';

export const MARKET_BASED_NOTES = Object.freeze({
  scope2_market_based_not_modelled:
    'Market-based Scope 2 accounting (renewable energy certificates and other contractual instruments) is not modelled.',
});
export const MARKET_BASED_FALLBACK =
  'Market-based Scope 2 accounting is not modelled.';

export const ITC_ADVISER_CAVEAT = 'Confirm with a qualified tax advisor.';

export const SOLAR_ITC_DEADLINE =
  'Solar tax credit deadline: the project must be placed in service by December 31, 2027 unless construction began by July 4, 2026. ' +
  'Confirm with a qualified tax advisor.';

export const PERMIT_AHJ_NOTE =
  'Permit and AHJ confirmation required for the generator operating mode shown here.';

export const ENGINEERING_STUDIES_REQUIRED = 'Engineering studies still required.';
