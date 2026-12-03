// Codes and standards checklist items for the proposal (owner: codes-standards-reviewer).
// Pure data: no engine numbers, no network, no Date. Plain text only (rendered as React text nodes).
// Basis: docs/08 (standards stack, interconnection), docs/04 §4.4 (BESS safety), docs/05 §5.2 (NSPS IIII, NFPA 110),
// docs/01 (grid-forming rule). Human-readable companion: app/docs/codes-checklist.md.
//
// Field contract (each item):
//   id            stable id, "CS-NN"
//   item          what must be checked, in plain language
//   standard      code, standard or rule name
//   edition       edition assumed (an edition not confirmed in docs/ is marked V via `status`)
//   applies_when  plain-language trigger
//   applies_to    tags: always | pv | bess | genset | islanding | export | offgrid
//   who_reviews   qualified reviewers (REVIEWERS values)
//   source        docs/sources.md ids ("S04" or "S08; S09"), or "none" when docs/sources.md has no entry
//   status        H | M | V (the weakest of the source status and the edition confirmation)
//   title, summary  derived display strings read by Proposal.jsx (title/name/standard and summary/text/note)
//
// Nothing here is a code-compliance determination or an engineering, legal or permit sign-off.

export const REVIEWERS = Object.freeze({
  pe: 'licensed professional engineer (PE)',
  ahj: 'authority having jurisdiction (AHJ) / fire marshal',
  utility: 'local electric utility',
  air: 'state or local air-quality regulator',
});

const R = REVIEWERS;

const RAW = [
  {
    id: 'CS-01',
    item: 'Islanding needs a grid-forming source. The study counts solar output during an outage only when a battery inverter or a generator is present, and it assumes the battery inverter can form the grid. A solar-only system with grid-following inverters is not counted, because IEEE 1547 anti-islanding trips those inverters when the grid is lost. The grid-forming capability, the isolation device or transfer switch, and the transition type (break-before-make or seamless) are not specified by this study.',
    standard: 'IEEE 1547 anti-islanding and the grid-forming topology rule',
    edition: 'IEEE 1547-2018',
    applies_when: 'Any design for which outage survival is reported.',
    applies_to: ['islanding', 'pv', 'bess', 'genset'],
    who_reviews: [R.pe, R.utility],
    source: 'S04',
    status: 'H',
  },
  {
    id: 'CS-02',
    item: 'Inverter interconnection settings (ride-through category, voltage regulation such as volt-var and volt-watt, anti-islanding, and the communication interface) must be set to the utility\'s requirements.',
    standard: 'IEEE 1547',
    edition: 'IEEE 1547-2018',
    applies_when: 'The design includes solar or battery inverters connected to the utility.',
    applies_to: ['pv', 'bess'],
    who_reviews: [R.utility, R.pe],
    source: 'S04',
    status: 'H',
  },
  {
    id: 'CS-03',
    item: 'The equipment list must cite inverter conformance testing to IEEE 1547.1 for each inverter model. This study does not check equipment certifications.',
    standard: 'IEEE 1547.1',
    edition: 'IEEE 1547.1-2020',
    applies_when: 'The design includes solar or battery inverters connected to the utility.',
    applies_to: ['pv', 'bess'],
    who_reviews: [R.utility, R.pe],
    source: 'S05',
    status: 'H',
  },
  {
    id: 'CS-04',
    item: 'Each inverter line item needs a UL 1741 Supplement SB listing. Any export limit modelled here assumes a certified power control system or a non-export scheme that the utility accepts.',
    standard: 'UL 1741 Supplement SB',
    edition: 'UL 1741, 3rd edition, Supplement SB',
    applies_when: 'The design includes solar or battery inverters, or an export limit.',
    applies_to: ['pv', 'bess', 'export'],
    who_reviews: [R.utility, R.ahj, R.pe],
    source: 'S06',
    status: 'M',
  },
  {
    id: 'CS-05',
    item: 'The battery system needs a UL 9540 system listing. The listing is not checked by this study.',
    standard: 'UL 9540',
    edition: 'edition not stated in the project sources; confirm the current edition',
    applies_when: 'The design includes a battery.',
    applies_to: ['bess'],
    who_reviews: [R.ahj, R.pe],
    source: 'S10',
    status: 'V',
  },
  {
    id: 'CS-06',
    item: 'A UL 9540A test report is needed for the battery product. The 6th edition adds an installation-level large-scale fire test that includes a post-deflagration scenario.',
    standard: 'UL 9540A',
    edition: 'UL 9540A, 6th edition',
    applies_when: 'The design includes a battery.',
    applies_to: ['bess'],
    who_reviews: [R.ahj, R.pe],
    source: 'S09',
    status: 'H',
  },
  {
    id: 'CS-07',
    item: 'Battery siting and fire protection must be designed to NFPA 855. The 2026 edition (section 9.2.1) calls for large-scale fire testing, including vent-gas ignition where flammable gas release is a hazard, and outdoor enclosure spacing analysed with expected wind. Setbacks, separation, fire-department access, and fire detection and suppression are not designed by this study. The study includes a BESS fire-protection cost line for both indoor and outdoor siting, priced as a share of the battery cost (an indoor fraction and an outdoor fraction, both unverified planning assumptions). That line is a cost allowance only: the study does not design setbacks, suppression or detection. Confirm the fire-protection scope in the vendor quote.',
    standard: 'NFPA 855',
    edition: 'NFPA 855, 2026 edition',
    applies_when: 'The design includes a battery, indoors or outdoors.',
    applies_to: ['bess'],
    who_reviews: [R.ahj, R.pe],
    source: 'S08; S09',
    status: 'H',
  },
  {
    id: 'CS-08',
    item: 'Solar wiring and disconnects must be designed to NEC Article 690.',
    standard: 'NFPA 70 (NEC) Article 690',
    edition: 'NEC 2026',
    applies_when: 'The design includes solar.',
    applies_to: ['pv'],
    who_reviews: [R.pe, R.ahj],
    source: 'S07',
    status: 'M',
  },
  {
    id: 'CS-09',
    item: 'The point of interconnection must be checked under NEC Article 705 (busbar loading, supply-side connection or a power control system). This study does not perform that check.',
    standard: 'NFPA 70 (NEC) Article 705',
    edition: 'NEC 2026',
    applies_when: 'Any source operates in parallel with the utility.',
    applies_to: ['pv', 'bess', 'export'],
    who_reviews: [R.pe, R.ahj, R.utility],
    source: 'S07',
    status: 'M',
  },
  {
    id: 'CS-10',
    item: 'The battery installation must be designed to NEC Article 706. In the 2026 edition section 706.16 was deleted, so backup capacity is sized under Article 702 (see CS-11), not Article 706.',
    standard: 'NFPA 70 (NEC) Article 706',
    edition: 'NEC 2026',
    applies_when: 'The design includes a battery.',
    applies_to: ['bess'],
    who_reviews: [R.pe, R.ahj],
    source: 'S07',
    status: 'M',
  },
  {
    id: 'CS-11',
    item: 'Optional standby capacity (generator or battery backup) and its transfer equipment must be sized under NEC Article 702. The outage simulation here is an energy estimate, not a code load calculation.',
    standard: 'NFPA 70 (NEC) Article 702',
    edition: 'NEC 2026',
    applies_when: 'The design serves loads during an outage.',
    applies_to: ['islanding', 'bess', 'genset'],
    who_reviews: [R.pe, R.ahj],
    source: 'S07',
    status: 'M',
  },
  {
    id: 'CS-12',
    item: 'If any backed-up load is an emergency or legally required standby load (for example life-safety loads at a clinic), other NEC articles and healthcare rules may apply instead of Article 702, and the AHJ may require a generator. This study does not classify loads. The sizing search never removes an existing generator: it keeps it in every option. A design entered without the existing generator (no generator, or a new one replacing it) is still simulated, but it is flagged with a warning, and its results assume the generator is gone. Removing or replacing a generator, and the emergency or standby source for life-safety loads, still need PE and AHJ confirmation.',
    standard: 'NFPA 70 (NEC) emergency and legally required standby articles; NFPA 110',
    edition: 'NEC 2026 (articles not listed in the project sources; confirm)',
    applies_when: 'Critical load includes life-safety, healthcare or legally required loads.',
    applies_to: ['always'],
    who_reviews: [R.pe, R.ahj],
    source: 'none',
    status: 'V',
  },
  {
    id: 'CS-13',
    item: 'Stand-alone (off-grid) operation is designed under NEC Article 710.',
    standard: 'NFPA 70 (NEC) Article 710',
    edition: 'NEC 2026',
    applies_when: 'The site has no utility connection (grid import limit set to zero).',
    applies_to: ['offgrid'],
    who_reviews: [R.pe, R.ahj],
    source: 'S07',
    status: 'M',
  },
  {
    id: 'CS-14',
    item: 'An emergency generator needs an NFPA 110 Level and Class. The Class sets the minimum run time on stored fuel, so the fuel tank must be sized to the chosen Class. If a Class is entered, the study checks the tank run time against that Class at rated load and at the design critical load, and warns if the tank falls short. When no Class is entered (the default), the tank is not checked against a Class. The study does not assign a Level or Class; the PE and AHJ choose them.',
    standard: 'NFPA 110',
    edition: 'edition not stated in the project sources (a retailer lists a 2025 edition as current; unverified)',
    applies_when: 'The design includes a generator.',
    applies_to: ['genset'],
    who_reviews: [R.pe, R.ahj],
    source: 'S51',
    status: 'V',
  },
  {
    id: 'CS-15',
    item: 'A microgrid controller must provide dispatch and transition functions (disconnect, reconnect, resynchronize). The study models hourly dispatch only; controller testing applies at commissioning.',
    standard: 'IEEE 2030.7 and IEEE 2030.8',
    edition: 'IEEE 2030.7-2017; IEEE 2030.8-2018',
    applies_when: 'The design can island (battery or generator present).',
    applies_to: ['islanding'],
    who_reviews: [R.pe, R.utility],
    source: 'S02; S03',
    status: 'H',
  },
  {
    id: 'CS-16',
    item: 'Wholesale market participation through a DER aggregation is not modelled and earns no revenue in this study.',
    standard: 'FERC Order No. 2222',
    edition: 'Order No. 2222 (2020)',
    applies_when: 'Only if the owner later seeks wholesale market revenue.',
    applies_to: ['always'],
    who_reviews: [R.utility],
    source: 'S34',
    status: 'H',
  },
  {
    id: 'CS-17',
    item: 'The utility interconnection process (application tier, screens, possible impact studies, interconnection agreement and permission to operate) is state- and utility-specific. Feeder hosting capacity, any export limit and the schedule are assumptions until the utility confirms them.',
    standard: 'Utility interconnection rules',
    edition: 'Utility- and state-specific; no single edition',
    applies_when: 'The design connects to the utility.',
    applies_to: ['always'],
    who_reviews: [R.utility],
    source: 'S44',
    status: 'V',
  },
  {
    id: 'CS-18',
    item: 'An emergency compression-ignition engine may run without limit in emergencies but is limited to 100 hours per year for maintenance and readiness, of which no more than 50 may be non-emergency. The study treats the generator as emergency-only by default; any economic use needs a non-emergency permit confirmed by the air regulator.',
    standard: '40 CFR Part 60 Subpart IIII (NSPS for stationary compression-ignition engines)',
    edition: 'Current eCFR text as summarized in the project sources',
    applies_when: 'The design includes a diesel generator.',
    applies_to: ['genset'],
    who_reviews: [R.air],
    source: 'S35',
    status: 'H',
  },
  {
    id: 'CS-19',
    item: 'A state or local air permit (or registration) may be needed for a new or modified generator, and it can set run-hour limits stricter than the federal rule. Not checked by this study.',
    standard: 'State and local air permitting rules',
    edition: 'Jurisdiction-specific; not in the project sources',
    applies_when: 'The design includes a new generator or changes how an existing one runs.',
    applies_to: ['genset'],
    who_reviews: [R.air],
    source: 'none',
    status: 'V',
  },
];

const STATUS_WORDS = Object.freeze({ H: 'primary source checked', M: 'confirm before quoting', V: 'unverified' });

function summaryOf(it) {
  const src = it.source === 'none' ? 'no entry in the project bibliography' : it.source.split('; ').map((s) => `[${s}]`).join(' ');
  const ed = /^edition not stated/.test(it.edition) ? `Edition: ${it.edition}` : `Edition assumed: ${it.edition}`;
  return `${it.item} ${ed}; confirm local adoption. Applies when: ${it.applies_when} ` +
    `To be reviewed by: ${it.who_reviews.join('; ')}. Source: ${src} (${it.status}, ${STATUS_WORDS[it.status]}). ` +
    'Not a code-compliance determination.';
}

export const CODE_ITEMS = Object.freeze(RAW.map((it) => Object.freeze({
  ...it,
  applies_to: Object.freeze([...it.applies_to]),
  who_reviews: Object.freeze([...it.who_reviews]),
  title: `${it.standard} (${it.edition})`,
  summary: summaryOf(it),
})));

/**
 * Items relevant to a design. flags: { pv, bess, genset, islanding, export, offgrid } booleans.
 * Pure helper for the proposal owner; items tagged 'always' are always kept.
 */
export function codeItemsFor(flags = {}) {
  return CODE_ITEMS.filter((it) => it.applies_to.some((t) => t === 'always' || flags[t] === true));
}

export default CODE_ITEMS;
