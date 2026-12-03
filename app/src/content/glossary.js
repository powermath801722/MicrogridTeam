// Plain-language glossary (owner: proposal-copywriter). No engine numbers here; definitions only.
export const GLOSSARY = Object.freeze([
  { term: 'Microgrid', definition: 'A site-level power system with its own generation and storage that can keep critical loads running when the utility grid is down.' },
  { term: 'PV (solar)', definition: 'Photovoltaic panels. Rated in kilowatts DC (kWdc); the inverter converts to AC.' },
  { term: 'BESS', definition: 'Battery energy storage system. Usable energy (kWh) is what the site can draw; nameplate is the label figure and is larger.' },
  { term: 'Genset', definition: 'Engine generator, usually diesel or natural gas. Emergency-only by default: it runs in outages plus a test schedule.' },
  { term: 'kW and kWh', definition: 'kW is power (how fast energy flows); kWh is energy (power over time). A 100 kW load for one hour uses 100 kWh.' },
  { term: 'Load data tier', definition: 'How good the site load data is. L1 is utility interval data, L2 is submetered data, L3 is monthly bills, L4 is building type only. L3, L4 and synthetic samples give screening estimates.' },
  { term: 'Screening estimate', definition: 'An early, low-cost estimate used to decide whether a project merits a detailed study. It is not a design.' },
  { term: 'Critical load', definition: 'The part of the site load that must stay powered during an outage, such as refrigeration, life-safety and communications.' },
  { term: 'Survival (outage)', definition: 'Share of the 8,760 possible outage start hours in which all critical load is served for the whole outage length, in a simulated typical weather year. It is an estimate, not a promise.' },
  { term: 'TMY', definition: 'Typical meteorological year: a composite of typical weather months. It does not include extreme weather.' },
  { term: 'Demand charge', definition: 'A utility charge based on the highest power draw in a billing month, in dollars per kW.' },
  { term: 'Peak shaving', definition: 'Using the battery to hold grid draw below a target so demand charges fall. Savings shown are an upper bound.' },
  { term: 'Upper bound', definition: 'The best case under ideal assumptions. Real results are expected to be lower.' },
  { term: 'ITC', definition: 'Investment tax credit for qualifying solar and storage. Eligibility depends on technology, construction start date, placed-in-service date and compliance flags. Confirm with a qualified tax advisor.' },
  { term: 'FEOC', definition: 'Foreign entity of concern rules that restrict credits for equipment with prohibited foreign content. This study records an attestation and cannot verify supply chains.' },
  { term: 'MACRS', definition: 'Modified Accelerated Cost Recovery System: the tax depreciation schedule for business equipment, by recovery class. Solar and storage use the 5-year class; other equipment such as the generator and controls uses the class stated in the proposal. Confirm with a tax adviser.' },
  { term: 'NPV', definition: 'Net present value: the sum of discounted yearly cash flows over the study horizon. Positive means the discounted benefits exceed discounted costs under the assumptions used.' },
  { term: 'IRR', definition: 'Internal rate of return: the discount rate at which NPV is zero. Shown as n/a when cash flows never change sign.' },
  { term: 'Payback', definition: 'Years until cumulative cash flow turns positive. Shown as never within horizon when it does not, and as no up-front outlay when there is no outlay to recover.' },
  { term: 'LCOE', definition: 'Levelized cost of energy supplied by the microgrid: discounted lifetime costs divided by discounted energy delivered.' },
  { term: 'Location-based emissions', definition: 'Scope 2 method using the average emission rate of the local grid subregion (eGRID total output).' },
  { term: 'Estimated avoided emissions', definition: 'A simple estimate using the non-baseload eGRID rate, which approximates the plants that change output at the margin. Net of on-site generator combustion. Hourly marginal data (Cambium) is planned for a later version.' },
  { term: 'Market-based Scope 2', definition: 'Accounting that uses contractual instruments such as renewable energy certificates. Not modelled in this study.' },
  { term: 'AHJ', definition: 'Authority having jurisdiction: the local official or agency that enforces codes and issues permits.' },
  { term: 'PE', definition: 'Licensed professional engineer who stamps the final design.' },
  { term: 'Provenance', definition: 'Where each assumption came from: a cited source (S number), the user, or a vendor quote.' },
  { term: 'Evidence status (H/M/V)', definition: 'H means primary and checked, M means secondary and to be confirmed before quoting, V means unverified.' },
]);

export function findGlossaryEntry(term) {
  const t = String(term).toLowerCase();
  return GLOSSARY.find((g) => g.term.toLowerCase() === t) ?? null;
}
