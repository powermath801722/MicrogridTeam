// Static UI copy (owner: proposal-copywriter). Plain text only; no engine numbers.
export const APP_NAME = 'Microgrid Feasibility Studio';
export const TAGLINE = 'Estimated sizing, simulation and pricing for solar + battery + generator microgrids.';

export const NAV = Object.freeze({
  home: 'Home',
  study: 'Study',
  results: 'Results',
  proposal: 'Proposal',
  ask: 'Ask the docs',
  resources: 'Resources',
});

export const BANNERS = Object.freeze({
  synthetic: 'SCREENING ESTIMATE: the load is a sample or a modelled profile, not this facility\'s own meter data. See the data sources.',
  modelled: 'SCREENING ESTIMATE: the load is modelled from public NREL data, not this facility\'s own meter data. See the data sources.',
  screening: 'Screening estimate: load data is not utility interval data.',
  itcDeadline: 'Solar tax credit: placed in service by December 31, 2027 (confirm with a qualified tax advisor).',
  demandUpperBound: 'Demand savings are an upper bound (perfect foresight).',
  degradationOff: 'Degradation is switched off, so long-run results are optimistic.',
  resilience: 'Resilience is simulated over a typical weather year; an estimate, not a promise.',
});

export const LABELS = Object.freeze({
  estimated: 'Estimated',
  upperBound: 'Upper bound',
  notAvailable: 'not available',
  notApplicable: 'n/a',
  neverWithinHorizon: 'never within horizon',
  locationBased: 'Location-based (eGRID total output)',
  estimatedAvoided: 'Estimated avoided (eGRID non-baseload)',
  viewDataTable: 'View data table',
  printPdf: 'Print or save as PDF',
});

export const EMPTY_STATES = Object.freeze({
  noResult: 'No study has been run yet. Choose a sample site or enter your own to see results.',
  noItcDates: 'Enter the construction start date and the placed-in-service date to estimate the tax credit. Until then no credit is applied.',
});

export const PRIVACY_COPY =
  'Your site data and uploaded files stay in this browser. Nothing is sent to a server except the optional Q&A question and, only if you opt in, the location and system fields for a live solar profile.';

export const ASK_COPY = Object.freeze({
  title: 'Ask the project documents',
  disclaimer: 'Answers come only from the project documents and may be incomplete; not legal, tax or engineering advice.',
  privacy:
    'Privacy: only the text of your question is sent, through this site\'s server function, to the Anthropic API to draft an answer from the project documents. ' +
    'Your site data and uploaded files are not sent. Do not type personal, confidential or customer-identifying information into the question.',
  refusal: 'I can\'t answer that from the project documents.',
});
