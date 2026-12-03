// Resources page data (owner: frontend-engineer; REQ-RES-01, ADR 0002 section 5.4).
// Library names, versions and documentation URLs are the architect's table in ADR 0001.
// Data sources and standards are copied from docs/sources.md (S## id, H/M/V status and URL);
// src/data/resources.test.js re-checks them against that file. External links are rendered with
// rel="noopener noreferrer". No URL appears twice across LIBRARIES, DATA_SOURCES, STANDARDS and PROJECT_LINKS.

export const LIBRARIES = [
  { name: 'react', version: '18.3.1', kind: 'runtime', purpose: 'UI library', docs_url: 'https://18.react.dev/' },
  { name: 'react-dom', version: '18.3.1', kind: 'runtime', purpose: 'DOM renderer', docs_url: 'https://18.react.dev/reference/react-dom' },
  { name: 'react-router-dom', version: '7.18.7', kind: 'runtime', purpose: 'Client-side routing (library mode)', docs_url: 'https://reactrouter.com/home' },
  { name: 'vite', version: '7.3.8', kind: 'dev', purpose: 'Dev server and production bundler', docs_url: 'https://vite.dev/guide/' },
  { name: '@vitejs/plugin-react', version: '5.2.0', kind: 'dev', purpose: 'JSX transform and Fast Refresh for Vite', docs_url: 'https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react' },
  { name: 'vitest', version: '5.1.2', kind: 'dev', purpose: 'Test runner', docs_url: 'https://vitest.dev/guide/' },
  { name: 'playwright', version: '1.63.0', kind: 'dev', purpose: 'Browser smoke test (Chromium), run by npm run test:e2e and CI', docs_url: 'https://playwright.dev/docs/intro' },
  { name: 'jsdom', version: '27.4.0', kind: 'dev', purpose: 'DOM environment for component tests', docs_url: 'https://github.com/jsdom/jsdom' },
  { name: '@testing-library/react', version: '16.3.3', kind: 'dev', purpose: 'Render and query React components in tests', docs_url: 'https://testing-library.com/docs/react-testing-library/intro/' },
  { name: '@testing-library/dom', version: '10.4.2', kind: 'dev', purpose: 'DOM queries (peer of the React testing library)', docs_url: 'https://testing-library.com/docs/dom-testing-library/intro/' },
  { name: '@testing-library/jest-dom', version: '6.9.1', kind: 'dev', purpose: 'DOM matchers for tests', docs_url: 'https://github.com/testing-library/jest-dom' },
  { name: '@testing-library/user-event', version: '14.6.13', kind: 'dev', purpose: 'Realistic keyboard and mouse events in tests', docs_url: 'https://testing-library.com/docs/user-event/intro/' },
  { name: 'axe-core', version: '4.14.1', kind: 'dev', purpose: 'Automated accessibility checks', docs_url: 'https://github.com/dequelabs/axe-core' },
  { name: 'smol-toml', version: '1.9.1', kind: 'dev', purpose: 'Parse netlify.toml in configuration tests', docs_url: 'https://github.com/squirrelchat/smol-toml' },
  { name: 'Playwright', version: null, kind: 'platform', purpose: 'Chromium browser used by the smoke test (cached in CI)', docs_url: 'https://playwright.dev/docs/browsers' },
  { name: 'Node.js 22', version: '22', kind: 'platform', purpose: 'Runtime for the build, tests and Netlify Functions', docs_url: 'https://nodejs.org/docs/latest-v22.x/api/' },
  { name: 'Netlify Functions', version: null, kind: 'platform', purpose: 'Server-side Q&A and live PVWatts endpoints', docs_url: 'https://docs.netlify.com/functions/overview/', source_id: 'S45', status: 'H' },
  { name: 'Netlify file-based configuration (netlify.toml)', version: null, kind: 'platform', purpose: 'Build, redirects and security headers', docs_url: 'https://docs.netlify.com/configure-builds/file-based-configuration/' },
];

export const DATA_SOURCES = [
  { id: "S11", name: "PVWatts V8 API (NREL/NLR)", status: "H", url: "https://developer.nlr.gov/docs/solar/pvwatts/v8/", used_for: "Hourly PV production profiles (bundled TMY and optional live request)" },
  { id: "S12", name: "National Solar Radiation Database (NSRDB)", status: "H", url: "https://nsrdb.nlr.gov/", used_for: "Weather and irradiance behind the PVWatts TMY profiles" },
  { id: "S13", name: "PVWatts Version 5 Manual (Dobos, 2014)", status: "H", url: "https://docs.nlr.gov/docs/fy14osti/62641.pdf", used_for: "Default 14% system-loss breakdown" },
  { id: "S14", name: "Photovoltaic degradation rates: an analytical review (Jordan and Kurtz, 2013)", status: "H", url: "https://doi.org/10.1002/pip.1182", used_for: "PV degradation default (0.5%/yr)" },
  { id: "S38", name: "Degradation of commercial lithium-ion cells (Preger et al., 2020)", status: "H", url: "https://doi.org/10.1149/1945-7111/abae37", used_for: "Battery round-trip efficiency range and calendar fade defaults" },
  { id: "S39", name: "NREL/NLR BLAST-Lite battery lifetime models", status: "M", url: "https://github.com/NREL/BLAST-Lite", used_for: "Battery cycle-fade default" },
  { id: "S31", name: "U.S. EPA eGRID2023 summary tables", status: "H", url: "https://www.epa.gov/egrid/summary-data", used_for: "Location-based and non-baseload emission factors by subregion" },
  { id: "S32", name: "NREL/NLR Cambium 2024", status: "H", url: "https://www.nlr.gov/analysis/cambium", used_for: "Hourly marginal emission rates (reference; not used in v1 calculations)" },
  { id: "S56", name: "EPA GHG emission factors hub and AP-42 (diesel engines)", status: "H", url: "https://www.epa.gov/climateleadership/ghg-emission-factors-hub", used_for: "Diesel combustion CO2 per gallon" },
  { id: "S25", name: "OpenEI Utility Rate Database (URDB)", status: "H", url: "https://openei.org/wiki/Utility_Rate_Database", used_for: "Tariff structure reference (URDB import is planned for v2)" },
  { id: "S27", name: "IRS Notice 2025-42 (beginning of construction, 45Y/48E)", status: "H", url: "https://www.irs.gov/pub/irs-drop/n-25-42.pdf", used_for: "Begin-construction rules for the solar tax credit deadline" },
  { id: "S26", name: "OBBBA summary: Sidley Austin (Jul 2025)", status: "H", url: "https://www.sidley.com/en/insights/newsupdates/2025/07/the-one-big-beautiful-bill-act-navigating-the-new-energy-landscape", used_for: "Solar credit phase-out dates and storage phase-out" },
  { id: "S28", name: "OBBBA summary: Stoel Rives", status: "H", url: "https://www.stoel.com/insights/publications/the-one-big-beautiful-bill-modifies-renewable-energy-tax-credits", used_for: "Storage credit is not subject to the wind/solar phase-out; FEOC material-assistance thresholds" },
  { id: "S29", name: "FEOC cost-ratio thresholds: Energy Toolbase", status: "M", url: "https://www.energytoolbase.com/big-beautiful-bill/renewable-credits-energy-resources/", used_for: "Storage FEOC thresholds by year" },
  { id: "S55", name: "IRS Notice 2025-08 and successors (domestic content)", status: "M", url: "https://www.irs.gov/credits-deductions/domestic-content-bonus-credit", used_for: "Domestic-content bonus inputs" },
  { id: "S30", name: "26 U.S.C. 168(e)(3)(B)(vi), 5-year MACRS", status: "M", url: "https://www.law.cornell.edu/uscode/text/26/168", used_for: "Depreciation schedule for energy property" },
  { id: "S22", name: "ICE Calculator 2.0 Phase 1 final report (LBNL)", status: "H", url: "https://emp.lbl.gov/publications/ice-calculator-20-final-report-phase", used_for: "Value of lost load for the optional resilience value" },
  { id: "S23", name: "ICE Calculator 2 Initiative, NRECA final report (LBNL)", status: "H", url: "https://eta-publications.lbl.gov/sites/default/files/2026-10/ice_2.0_nreca_final_report_28oct2026.pdf", used_for: "Interruption cost reference" },
  { id: "S19", name: "REopt resilience (NREL/NLR)", status: "H", url: "https://docs.nlr.gov/docs/fy20osti/76678.pdf", used_for: "Outage simulator method: an outage starting every hour" },
  { id: "S20", name: "REopt.jl (NREL/NLR GitHub)", status: "M", url: "https://github.com/NREL/REopt.jl", used_for: "Reference optimizer for cross-checks" },
  { id: "S21", name: "HOMER Pro manual", status: "M", url: "https://homerenergy.com/products/pro/docs/latest/index.html", used_for: "Load-following and cycle-charging dispatch, generator fuel curve" },
  { id: "S16", name: "NREL/NLR Annual Technology Baseline (ATB) 2024", status: "H", url: "https://atb.nlr.gov/electricity/2024/utility-scale_battery_storage", used_for: "PV and battery capital cost benchmarks" },
  { id: "S54", name: "ATB 2024 Electricity Update (NREL/NLR)", status: "H", url: "https://docs.nlr.gov/docs/fy24osti/89960.pdf", used_for: "Commercial PV and battery cost benchmarks" },
  { id: "S17", name: "BloombergNEF 2025 Lithium-Ion Battery Price Survey", status: "H", url: "https://about.bnef.com/insights/clean-transport/lithium-ion-battery-pack-prices-fall-to-108-per-kilowatt-hour-despite-rising-metal-prices-bloombergnef/", used_for: "Pack prices (context only; never used as installed cost)" },
  { id: "S24", name: "NREL End-Use Load Profiles (ComStock/ResStock)", status: "H", url: "https://www.nlr.gov/buildings/end-use-load-profiles", used_for: "Commercial building load-shape reference" },
  { id: "S50", name: "Phase I Microgrid Cost Study (NREL, 2018)", status: "M", url: "https://docs.nlr.gov/docs/fy19osti/67821.pdf", used_for: "Microgrid controls cost floor" },
  { id: "S57", name: "NREL ComStock End-Use Load Profiles, Hillsborough County FL outpatient (comstock_amy2018_release_1, 2018 weather)", status: "H", url: "https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/end-use-load-profiles-for-us-building-stock/2021/comstock_amy2018_release_1/timeseries_aggregates/by_county/state=FL/g1200570-outpatient.csv", used_for: "15-minute outpatient load profile for the sample site" },
  { id: "S58", name: "Tampa Electric, Important Rate Information for Commercial and Industrial Customers (January 2026)", status: "H", url: "https://www.tampaelectric.com/4ad05f/siteassets/files/rates/commratesinsert_jan2026.pdf", used_for: "GSD demand, energy and clause rates" },
  { id: "S59", name: "Tampa Electric tariff, Section 6", status: "H", url: "https://www.tampaelectric.com/siteassets/files/tariff/tariffsection6.pdf", used_for: "Rate schedule index and 30-minute billing demand definitions" },
];

export const STANDARDS = [
  { id: "S04", name: "IEEE Std 1547-2018", status: "H", url: "https://standards.ieee.org/ieee/1547/5915/", used_for: "Interconnection and interoperability of DERs" },
  { id: "S05", name: "IEEE Std 1547.1-2020", status: "H", url: "https://standards.ieee.org/ieee/1547.1/6017/", used_for: "Conformance test procedures" },
  { id: "S02", name: "IEEE Std 2030.7-2017", status: "H", url: "https://standards.ieee.org/ieee/2030.7/5941/", used_for: "Microgrid controller specification" },
  { id: "S03", name: "IEEE Std 2030.8-2018", status: "H", url: "https://standards.ieee.org/ieee/2030.8/6164/", used_for: "Microgrid controller testing" },
  { id: "S48", name: "IEEE Std 1366-2022", status: "H", url: "https://standards.ieee.org/ieee/1366/10567/", used_for: "Distribution reliability indices (SAIDI, SAIFI)" },
  { id: "S06", name: "UL 1741 Supplement SB", status: "M", url: "https://www.ul.com/services/ul-1741-sb", used_for: "Grid-support inverter certification" },
  { id: "S10", name: "UL 9540", status: "M", url: "https://www.ul.com/services/energy-storage-system-testing-and-certification", used_for: "Energy storage system listing" },
  { id: "S09", name: "UL 9540A (6th ed.)", status: "H", url: "https://courses.mayfield.energy/blog/2026-nfpa-855-chapter-9-9-2-1-testing", used_for: "Battery fire propagation test method" },
  { id: "S08", name: "NFPA 855-2026", status: "H", url: "https://www.ul.com/thecodeauthority/knowledge/understanding-UL-9540A-NFPA-855", used_for: "Stationary energy storage installation and fire safety" },
  { id: "S51", name: "NFPA 110", status: "M", url: "https://www.nfpa.org/codes-and-standards/nfpa-110-standard-development/110", used_for: "Emergency and standby power systems" },
  { id: "S07", name: "NFPA 70, National Electrical Code (NEC) 2026", status: "M", url: "https://www.nfpa.org/codes-and-standards/nfpa-70-standard-development/70", used_for: "Articles 690, 702, 705, 706 and 710 for PV, standby power and storage" },
  { id: "S34", name: "FERC Order No. 2222", status: "H", url: "https://www.ferc.gov/media/ferc-order-no-2222-fact-sheet", used_for: "DER aggregation in wholesale markets" },
  { id: "S35", name: "40 CFR Part 60 Subpart IIII", status: "H", url: "https://www.ecfr.gov/current/title-40/chapter-I/subchapter-C/part-60/subpart-IIII", used_for: "Emergency engine run-hour limits" },
  { id: "S33", name: "GHG Protocol Scope 2 Guidance", status: "H", url: "https://ghgprotocol.org/scope-2-guidance", used_for: "Location-based versus market-based accounting" },
];

// Sources cited by defaults or the engine that are not listed in the tables above (status copied from docs/sources.md).
const EXTRA_SOURCE_STATUS = { S18: 'M' }; // S18 Lazard LCOE+ (discount-rate default)

/** S## -> 'H'|'M'|'V' for every source a default can cite, so assumptions tables never show "not shown" (v1-feedback #12). */
export const SOURCE_STATUS_ALL = Object.freeze({
  ...Object.fromEntries([...DATA_SOURCES, ...STANDARDS].map((s) => [s.id, s.status])),
  ...EXTRA_SOURCE_STATUS,
});

export const PROJECT_LINKS = [
  { label: 'Project repository', url: 'https://github.com/powermath801722/MicrogridTeam' },
  { label: 'Course guide', url: 'https://claude.ai/artifact/NTCut33EUofio3qY7ZNCXQ' },
];

export const PRIVACY_NOTE =
  'Your site data and uploaded interval files are processed in this browser and are not sent to a server. ' +
  'Only the optional Q&A question, and, if you opt in, the location and system fields for a live solar profile, leave the browser. ' +
  'Treat any interval data as sensitive: it can reveal when a building is occupied.';
