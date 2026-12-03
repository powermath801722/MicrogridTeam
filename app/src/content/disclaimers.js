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
    covers: 'Building and fire-code permits, fire-code siting of battery storage, inspection.',
    statement:
      'Code, permit and fire-safety statements are not a code-compliance determination. ' +
      'Confirm requirements with the authority having jurisdiction (AHJ) before design is fixed.',
  },
  air: {
    id: 'air',
    reviewer: 'the state or local air-quality regulator',
    covers: 'Air permits for the generator, including operating hours, testing hours and emission limits.',
    statement:
      'Generator air-permit statements are not a permit determination. ' +
      'Confirm the permit path and any operating-hour limits with the air-quality regulator, alongside the authority having jurisdiction.',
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

export const SYNTHETIC_NOTE = 'The load for this site is a sample or a modelled profile, not metered data from the facility itself; the data sources name which.';

export const SCREENING_BANNER =
  'Screening estimate: the load data for this site is not utility interval data, so every figure here is for early screening only.';

export const DEMAND_UPPER_BOUND_NOTE =
  'Upper bound: assumes the battery knows each month\'s peak in advance (perfect foresight). Real savings will usually be lower.';

export const SURVIVAL_CAVEATS = Object.freeze({
  tmy_deterministic_no_genset_failures:
    'Simulated over a typical weather year; an estimate, not a promise of performance in a real outage. Extreme weather is not represented, ' +
    'so real survival can be lower.',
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
  'Air-permit confirmation with the air-quality regulator and confirmation with the AHJ are required for the generator operating mode shown here.';

export const ENGINEERING_STUDIES_REQUIRED = 'Engineering studies still required.';

/** Grace F-03: the studies that the screening results do not replace. */
export const ENGINEERING_STUDIES_LIST =
  'Engineering studies still required include protection coordination, arc-flash, short-circuit, stability, ' +
  'utility interconnection impact and structural studies.';

/** Ruth F-2 / D4: single point of failure. */
export const GENSET_DEPENDENT_NOTE =
  'The resilience goal is met only with the generator in service, so the generator is a single point of failure. ' +
  'If it fails to start or to run, survival falls to the figure shown for operation without the generator.';
export const GENSET_DEPENDENT_UNKNOWN_NOTE =
  'The resilience goal is met only with the generator in service, so the generator is a single point of failure. ' +
  'Survival without the generator was not evaluated.';

/** Grace F-05: PV alone cannot run the site during an outage. */
export const PV_ONLY_OUTAGE_NOTE =
  'Solar alone does not keep the site running in an outage. Without a grid-forming source (a battery inverter set up to form the grid, or a generator), ' +
  'the solar inverters shut down when the grid fails, as required for utility interconnection, so no critical load is served.';
export const NOT_GRID_FORMING_NOTE =
  'The battery is not set up as a grid-forming source, so it cannot start or hold an islanded site on its own; ' +
  'survival depends on another grid-forming source such as a generator.';

/** Grace F-06: transfer type. */
export const TRANSITION_NOTES = Object.freeze({
  break_before_make:
    'The transfer to backup power is assumed to be break-before-make: critical loads see a brief interruption and restart. ' +
    'Loads that cannot tolerate that interruption need a different design.',
  seamless:
    'A seamless (no-interruption) transfer is assumed. This needs a grid-forming battery inverter and compatible switchgear; ' +
    'confirm it with the equipment manufacturer and the utility.',
});

/** Grace F-02 / F-16: battery listing and large-scale fire testing, with editions (edition status V: verify with the AHJ). */
export const BESS_LISTING_NOTE =
  'The battery system is expected to be listed to UL 9540, with large-scale fire test data under UL 9540A (sixth edition assumed). ' +
  'Installation is expected to follow NFPA 855 (2026 edition assumed). Editions in force depend on the local code adoption; the authority having jurisdiction decides.';
export const BESS_OUTDOOR_FIRE_NOTE =
  'Outdoor battery siting is assumed. Separation distances, spacing and fire-department access still need confirmation with the authority having jurisdiction. ' +
  'An outdoor fire-protection allowance (the outdoor fraction of battery cost) is already priced; the vendor quote must confirm its scope, and fire detection and protection must be included in the quote or priced separately.';
export const BESS_INDOOR_FIRE_NOTE =
  'Indoor battery siting is assumed, so a fire-protection cost line is included.';

/** Grace F-11: export caps and interconnection timing. */
export const EXPORT_INTERCONNECTION_NOTE =
  'The utility may cap exports or limit them by feeder hosting capacity, which would reduce export credit. ' +
  'Interconnection review and approval commonly take six to twelve months (unverified general range; ask the utility).';

/** Ruth F-3: solar deadline text by situation. */
export const SOLAR_DEADLINE_DENIED =
  'Solar tax credit shown as zero: with construction beginning after July 4, 2026, the system must be placed in service by December 31, 2027, and the dates entered miss that deadline. ' +
  'Confirm with a qualified tax advisor.';
export const SOLAR_DEADLINE_BINDING =
  'Solar tax credit depends on the deadline: placed in service after December 31, 2027 is allowed only if construction began by July 4, 2026, which must be shown by physical work or the safe harbor, with continuous progress. ' +
  'Confirm with a qualified tax advisor.';

/** Ruth F-4: owner tax status and elective pay. */
export const TAX_STATUS_NOTES = Object.freeze({
  taxable:
    'The owner is assumed to be a taxable entity that can use the tax credit and depreciation against its own tax liability. Confirm with a qualified tax advisor.',
  tax_exempt:
    'The owner is assumed to be tax-exempt, so the credit would be received through elective (direct) payment under section 6417, which requires IRS pre-filing registration before the return is filed. ' +
    'Depreciation benefits are not available to a tax-exempt owner, and special rules can apply to larger systems and to domestic content. Confirm with a qualified tax advisor.',
  unstated:
    'Owner tax status was not stated, so a taxable owner is assumed. A tax-exempt owner would use elective (direct) payment under section 6417, with IRS pre-filing registration, and could not use depreciation. Confirm with a qualified tax advisor.',
});

/** Ruth F-10. */
export const PV_PROFILE_MONEY_CAVEAT = 'Depends on the solar production profile used:';
export const UPPER_BOUND_PROPAGATES_NOTE =
  'Upper bound: includes demand-charge savings that assume perfect foresight, so this figure is an upper bound too.';

/** Ruth F-11. */
export const LCOE_LABEL = 'levelized cost of microgrid-supplied energy (includes battery and controls)';
export const LCOE_DEFINITION =
  'Levelized cost of microgrid-supplied energy is discounted lifetime cost divided by discounted lifetime energy supplied by the microgrid. ' +
  'It includes the battery and controls, so it is not comparable with a solar-only cost per kWh or with the utility rate.';

/** Grace F-15 / Ruth F-1 / ITC reasons. */
export const NO_GENSET_FOOTNOTE = 'No generator is part of this design, so generator reliability does not apply.';

export const ITC_RATE_TEXT = Object.freeze({
  RATE_30_PWA: 'prevailing-wage and apprenticeship requirements assumed met',
  RATE_30_UNDER_1MWAC: 'system assumed to be under one megawatt AC',
  RATE_6_BASE: 'base rate, because prevailing-wage and apprenticeship requirements are not assumed met and the system is not under one megawatt AC',
  DOMESTIC_CONTENT_10PP: 'domestic-content bonus from the customer flag, not verified',
  DOMESTIC_CONTENT_2PP: 'domestic-content bonus from the customer flag, not verified',
});

/** Cover stamp and warning wording (Ruth F-1). Keyed by engine warning code. */
export const WARNING_TEXT = Object.freeze({
  BESS_PACK_PRICE: 'The battery cost entered looks like a pack price, not an installed price; installed cost, and therefore the economics, may be understated.',
  DEGRADATION_OFF: 'Degradation of the solar array and battery is switched off; later-year savings and returns are overstated.',
  BENCHMARK_STALE: 'The cost benchmark is older than the analysis year supports; refresh prices with current quotes.',
  EXISTING_GENSET_REMOVED: 'This design removes the existing generator. Do not remove a generator that serves life-safety or legally required loads: the engineer of record and the authority having jurisdiction (AHJ) must confirm before any removal.',
  GENSET_SINGLE_POINT_OF_FAILURE: 'The resilience goal depends on one generator, which is a single point of failure. Read the survival figure without the generator next to the headline survival figure.',
  BENCHMARK_AGE_UNCHECKED: 'The age of the cost benchmark could not be checked against the analysis year, so installed costs may be out of date; confirm with current quotes.',
  PV_PRICE_BELOW_FLOOR: 'The solar installed price entered is below the screening floor used by this study; installed cost, and therefore the economics, may be understated. Confirm with a written quote.',
  BESS_FIRE_SCOPE_IN_QUOTE: 'Battery fire detection and suppression is not priced as a separate line for this outdoor siting; confirm that the vendor quote includes it, otherwise installed cost is understated.',
  ISOLATION_DEVICE_IN_CONTROLS: 'The isolation device or transfer switch is not priced as a separate line; it is assumed to be inside the controls cost. Confirm its scope and cost with a quote (unverified, V).',
  BESS_SALVAGE_CREDIT: 'The net present value includes an assumed residual value of the last battery replacement. This is an unverified (V) assumption; remove it or confirm it with a vendor before relying on the net present value.',
  GENSET_TANK_BELOW_NFPA110_CLASS: 'The generator fuel tank looks smaller than the run time needed for an NFPA 110 Class. This check is unverified (V); confirm the Level, Class and tank size with a licensed professional engineer and the AHJ.',
  ITC_ELECTIVE_PAY_DC_VERIFY: 'The domestic-content rule for elective (direct) pay on larger systems is not verified in this study. Confirm the tax credit amount with a CPA or qualified tax adviser; this is not tax advice.',
});
export const STAMP_PREFIX = 'Provisional figures: ';
export const WARNINGS_HEADING = 'Warnings and limitations';
export const WARNINGS_INTRO = 'The engine raised the warnings below. Each may qualify the figures it relates to.';
export const WARNINGS_EMPTY = 'The engine raised no warnings for this design.';

// Claim-level wording added in the final pass. No engine numbers; the numbers live in claims.
export const PAYBACK_NO_OUTLAY = 'no up-front outlay, so payback does not apply';
export const NET_REDUCTION_BASIS = 'net of the change in on-site combustion';
export const SALVAGE_LEAD = 'Assumed residual value of the last battery replacement, counted in the net present value';
export const SALVAGE_CAVEAT = 'Unverified (V): a straight-line residual credit for unused battery life, not a quote. Confirm with the vendor and a qualified tax adviser.';
export const GENSET_REMOVED_LEAD = 'Existing generator rating retained in this design (the existing generator is removed)';
export const TANK_WARNING_CODE = 'GENSET_TANK_BELOW_NFPA110_CLASS';

// ---- v1-feedback round (items 1, 4, 9, 10): single-source strings the proposal renders once ----
/** Item 1: construction begins after July 4, 2026, so the December 31, 2027 placed-in-service deadline binds. */
export const SOLAR_DEADLINE_AFTER_BOC =
  'Solar tax credit deadline: construction begins after July 4, 2026, so the system must be placed in service by December 31, 2027 to qualify. ' +
  'Confirm with a qualified tax advisor.';

/** Item 4: why there are two cost figures. */
export const COST_BASIS_LABEL = 'Engine cost basis (used for NPV)';
export const COST_BASIS_NOTE =
  'The proposed price is the engine cost basis plus contingency and markup. The headline economics use the proposed price, which is what the customer pays. The net present value at the engine cost basis is shown for reference. Contingency is counted in the price but not in the tax-credit or depreciation basis until it is spent on eligible work; a qualified tax adviser should confirm the basis.';
/** D-v2-2: basis labels for customer-facing economics. */
export const BASIS_PROPOSED = 'at the proposed price (what the customer pays)';
export const BASIS_ENGINE = 'at the engine cost basis';
export const NPV_ENGINE_REFERENCE_LEAD = 'Net present value at the engine cost basis (before contingency and markup)';

/** Item 9: the data tier is shown once, as a label and a note. */
export const DATA_TIER_TEXT = Object.freeze({
  L1: { label: 'utility interval data (L1)', note: 'The load comes from the facility\'s utility interval meter data.' },
  L2: { label: 'submetered data (L2)', note: 'The load comes from submetered data for this facility.' },
  L3: { label: 'screening-level load data (L3)', note: 'The load is screening-level data, not utility interval data.' },
  L4: { label: 'screening-level load data (L4)', note: 'The load is screening-level data, not utility interval data.' },
  modelled: { label: 'modelled (public or simulated data)', note: 'The load is a sample or modelled load profile, not this facility\'s own meter data; it is modelled from public or simulated data, not metered at this site.' },
  synthetic: { label: 'synthetic sample', note: 'The load is a sample or modelled load profile, not this facility\'s own meter data.' },
});
export const DATA_TIER_FALLBACK = Object.freeze({ label: 'screening-level load data', note: 'The load is screening-level data, not utility interval data.' });

/** Item 10: the studies the screening results do not replace, rendered once as a list. */
export const ENGINEERING_STUDIES = Object.freeze([
  { title: 'Protection coordination', text: 'Confirms that breakers, relays and inverter settings isolate a fault selectively, including when the site is islanded.' },
  { title: 'Arc-flash', text: 'Calculates incident energy and sets equipment labels and work practices for the added sources.' },
  { title: 'Short-circuit', text: 'Checks equipment ratings against the fault current added by the solar, battery and generator.' },
  { title: 'Stability', text: 'Checks that the sources share load and ride through transfers and load steps without tripping.' },
  { title: 'Interconnection impact', text: 'The utility\'s study of the project\'s effect on its feeder; its timing and any upgrade costs are set by the utility.' },
  { title: 'Structural', text: 'A structural engineer confirms the roof or ground mounts, battery pad and equipment loads.' },
]);

/** Item 5: simulation-cap wording. */
export const OUTAGE_CAP_SUFFIX = '(the longest outage simulated)';

export const EXEC_SURVIVAL_POINTER = 'Typical weather year; generator failures not modelled; see Resilience.';

// ---- v3 ----
export const ITC_TAX_BASIS_CAVEAT =
  'Assumes the tax basis is the price paid for installation and markup; contingency is counted in the price but not in the tax-credit or depreciation basis until it is spent on eligible work. A qualified tax adviser should confirm which lines qualify.';
export const BASIS_PROPOSED_SHORT = 'at the proposed price';
export const BASIS_ENGINE_SHORT = 'at the engine cost basis';
export const SPINNING_RESERVE_NOTE = (pct) => `Spinning reserve of ${pct} of load is held in islanded hours (user assumption, unverified). Generator output held as reserve serves the load first, then charges the battery; only the remainder is dumped. Fuel use is still counted at the generator's minimum load.`;

// ---- v3.1 ----
export const MACRS_CLASSES_NOTE = (energyYears, otherYears) =>
  `Depreciation (MACRS) uses the ${energyYears}-year class for solar and storage and the ${otherYears}-year class for the generator, controls, isolation device and utility interconnection (the ${otherYears}-year class is a user assumption, unverified). Confirm with a tax adviser.`;
export const INTERCONNECTION_NOT_INCLUDED_NOTE =
  'Utility interconnection and upgrade costs are not included in the capital cost (entered as $0). Obtain them from the utility; they are excluded from the tax-credit basis.';
