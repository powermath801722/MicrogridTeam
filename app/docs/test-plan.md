# Test plan and traceability: Microgrid Feasibility Studio v1

**Owner:** `qa-test-engineer` (Hana). **Written:** 2026-12-02. **Scope:** `app/`. `requirements.md` belongs to the product manager, so the REQ to test map lives here and should be copied into requirements.md section 6 by the product manager.

## 1. Strategy

| Layer | Where | What it proves | Evidence rule |
|---|---|---|---|
| Golden (hand-calculated) | `tests/golden/golden.test.mjs` | Seven small scenarios with the arithmetic in comments next to each expected value. None of the numbers were copied from engine output. | Expected value derived by hand first, test second. |
| Golden Result hashes | `tests/golden/hashes.test.mjs` | SHA-256 of the full Result for the 3 sample sites (REQ-ENG-14 AC3). These are **regression pins, not truth**; a deliberate engine/default/sample change updates them with a reason. | Pins taken from engine output at c076b13 plus QA edits; flagged as pins. |
| Reference cross-checks | `tests/crosscheck/reference.test.mjs` | PV yield vs docs/02 §2.3 bands (M, plausibility only), RTE identities [S38 H], genset curve [S21 M], eGRID unit conversion and table vs docs/09 [S31 H], diesel 10.2 kg/gal [S56 H], FEOC thresholds [S26 H/S29 M], MACRS table [S30 M]. | Each block names its `[S##]` and H/M/V status. |
| Property / invariants | `tests/property/invariants.test.mjs` | Seeds 11, 22, 33, 44, 55 (mulberry32, ADR 0002 §0.4): energy balance 1e-6, SOC window, no simultaneous charge/discharge, export cap, genset min-load and test-hours-only, tank bound, determinism, 8,760 outage starts, 336-point monotone survival curve, year-end wrap, more storage never hurts survival. Also the same invariants on the Result of the three sample sites. | Seed in every test name. |
| Requirement acceptance | `tests/acceptance/requirements.test.mjs` | Acceptance criteria driven through `runAnalysis` on mutated sample sites: validation blocks, warnings, ITC through the pipeline, finance identities, CSV ingestion hard failures. | Names REQ and AC in the test title. |
| Pipeline (mocked fetch) | `tests/pipeline.test.mjs` | sample site → (mocked live PV) → `runAnalysis` → `buildProposalCopy` → rendered `<Proposal>`; independent banned-phrase list; claims carry resultKey/dataTier/caveats; zero network calls. | `fetch` stubbed to throw. |
| Static / bundle | `tests/static.test.mjs`, `tests/static-config.test.mjs` | Determinism grep of `src/engine`; engine importable by plain Node 22; dist/ sentinel and key patterns; no `dangerouslySetInnerHTML`; netlify.toml headers. | Runs against `dist/` when present. |
| Builder unit tests | `src/**/*.test.*`, `tests/ask.test.mjs`, `tests/pvwatts.test.mjs`, `tests/scaffold.smoke.test.jsx` | Module-level behaviour written by each owner (35 files at c076b13). | Reviewed, not rewritten. |
| Browser smoke | `tests/e2e/smoke.mjs` (script only, not in vitest, not in package.json) | Home → sample run → dashboard → proposal → Resources → Q&A (mocked `/api/ask`) → 360 px overflow check on 6 routes; console errors; third-party requests. | Run: `cd app && npm run build && node tests/e2e/smoke.mjs`. Needs the global `playwright` (`npm root -g`) and a Chromium; it starts `vite preview` on port 4179 itself. |

Not covered and why: real PVWatts / Anthropic calls (no keys, mocked by design); `page.pdf()` print fidelity (REQ-PRO-05, not run); axe contrast in a real browser (jsdom axe only, see section 4); browser timing of the sizing search in a Web Worker (smoke measures the first analyse+render only).

## 2. Hand-calculated golden scenarios (summary)

| # | Scenario | Key hand result |
|---|---|---|
| 1 | Constant 100 kW, flat $0.10/kWh, $10/kW-month, $100/month fixed | Jan $8,540.00, Feb $7,820.00, year $100,800 (87,600 + 12,000 + 1,200) |
| 2 | 80 kW base with a 200 kW noon spike, 100 kW / 400 kWh battery | Target 100 kW every month, demand $24,000 → $12,000; RTE 0.81 adds 365 × 100 × (1/0.81 − 1) = 8,561.73 kWh import |
| 3 | PV 50 kW × 8 h, load 40 kW, net billing $0.045 | PV 146,000, export 29,200, import 233,600 kWh; bill $41,040 → $28,046; saving $12,994; cap 0 kW curtails 29,200 kWh |
| 4 | Genset 100 kW, min 30 %, F = 0.66 + 0.068 P | 10 kW request → 30 kW, 2.70 gal; 50 kW → 4.06 gal; 100 kW → 7.46 gal (13.405 kWh/gal); tank 3.0 gal ok, 2.0 gal off |
| 5 | Outage, critical 50 kW, 200 kWh, one start at 50 kWh | 4 h outage: 8,759 / 8,760 survive, worst start 100, survives 1 h; RTE 0.81 gives 3.6 h |
| 6 | ITC dates | 15 date/flag rows incl. 2027-12-31 vs 2028-01-01, BOC 2026-07-04 vs 07-05, FEOC 2025-12-31 vs 2026-01-01, 2034 storage |
| 7 | NPV/IRR | [-1000, 400×3] at 10 %: NPV −5.2592, IRR 9.70 %, payback 2.5 yr, discounted never; MACRS basis 850,000 |

## 3. Traceability map (REQ → test file → status)

Status key: **PASS** = automated test(s) green at this run; **PARTIAL** = some ACs automated, gaps listed; **RED** = a test written by QA fails and the code is wrong (defect id); **GAP** = no automated test; **n/a-v2**.
Builder tests are in `src/…` next to the module (named by file). QA tests are in `app/tests/…`.

| REQ | Test file(s) | Status | Notes |
|---|---|---|---|
| ENG-01 | `tests/property/invariants.test.mjs`; `src/engine/time.test.js`, `load.test.js`, `dispatch.test.js` | PASS | 8,760 length, finite; solar-noon DST golden is in `pv-data.test.js` (centroid check also in crosscheck) |
| ENG-02 | `tests/crosscheck/reference.test.mjs`, `golden.test.mjs` (pvHourly clip), `src/engine/pv.test.js`, `src/data/pv/pv-data.test.js` | PASS | bundled profiles are synthetic (V); yields inside docs/02 bands |
| ENG-03 | `tests/pipeline.test.mjs`, `tests/pvwatts.test.mjs`, `src/engine/pv.test.js` | PASS | live path mocked only |
| ENG-04 | `tests/acceptance/requirements.test.mjs`, `src/engine/load.test.js` | PASS | AC4 (unserved kWh/hours reported) via outage tests |
| ENG-05 | `tests/crosscheck/reference.test.mjs` (RTE), `tests/property`, `src/engine/battery.test.js` | PASS | |
| ENG-06 | `reference.test.mjs`, `requirements.test.mjs`, `battery.test.js` | PASS | replacement-year line asserted indirectly (year 13 inverter) |
| ENG-07 | `golden.test.mjs` (#4), `property`, `src/engine/genset.test.js` | PARTIAL | spinning-reserve 10 % not enforced (it.todo, finding D-07) |
| ENG-08 | `property`, `requirements.test.mjs`, `genset.test.js` | PASS | |
| ENG-09 | `golden.test.mjs` (#3), `property`, `dispatch.test.js` | PASS | |
| ENG-10 | `golden.test.mjs` (#2), `requirements.test.mjs` (monotone), `dispatch.test.js` | PASS | 'upper bound' text in `pipeline.test.mjs` and smoke |
| ENG-11 | `golden.test.mjs` (#5), `property`, `src/engine/outage.test.js` | PASS | |
| ENG-12 | `golden.test.mjs`, `property`, `pipeline.test.mjs` (caveat) | PASS | |
| ENG-13 | `src/engine/sizing.test.js`, `worker.test.js` | PARTIAL | 3 s browser timing not asserted in vitest (smoke reports first-run time only) |
| ENG-14 | `golden/hashes.test.mjs`, `property` (determinism), `static.test.mjs` | RED (1 test) | D-01: engine not importable by plain Node 22 (JSON import attribute) |
| ENG-15 | `requirements.test.mjs`, `property` (provenance), `src/data/defaults.test.js` | PASS | |
| ECO-01 | `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-02 | `golden.test.mjs` (#1, #3), `requirements.test.mjs`, `tariff.test.js` | PASS | |
| ECO-03 | `golden.test.mjs` (#6), `requirements.test.mjs`, `incentives.test.js` | PASS | |
| ECO-04 | `reference.test.mjs`, `requirements.test.mjs`, `incentives.test.js` | PASS | |
| ECO-05 | `golden.test.mjs` (#6/#7), `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-06 | `golden.test.mjs` (#7), `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-07 | `reference.test.mjs`, `requirements.test.mjs`, `emissions.test.js` | PASS | |
| ECO-08 | `pipeline.test.mjs`, `src/content/copy.test.js`, smoke | PASS | |
| DAT-01 | `src/pages/Study.test.jsx`, `studyModel.test.js`; smoke (labels) | PARTIAL | keyboard-only completion not automated |
| DAT-02 | `requirements.test.mjs`, `src/engine/load.test.js`, `ingest.test.js` | PARTIAL | AC4 (zero network from file select to results in a browser) not run; `ingest/` module is not wired (D-05) |
| DAT-03 | `pipeline.test.mjs` (±2 %), `sample-site.test.js`, smoke | PASS | |
| DAT-04 | none found | GAP | should-priority; owner frontend-engineer |
| DASH-01 | `src/charts/Dashboard.test.jsx`, smoke | PASS | |
| DASH-02 | `Dashboard.test.jsx`, smoke (18 svg) | PASS | |
| DASH-03 | `Dashboard.test.jsx`, smoke (tables) | PASS | jsdom axe only |
| DASH-04 | smoke (first run 0.9 s) | PARTIAL | what-if re-run speed not asserted |
| PRO-01 | `Proposal.test.jsx`, `pipeline.test.mjs`, smoke | PASS | |
| PRO-02 | `src/proposal/pricing.test.js` | PASS | |
| PRO-03 | `pricing.test.js`, `format.test.js` | PASS | |
| PRO-04 | `pipeline.test.mjs`, `copy.test.js` | PASS | |
| PRO-05 | `Proposal.test.jsx` (print spy), smoke (button) | PARTIAL | `page.pdf()` not run |
| ASK-01..04 | `tests/ask.test.mjs` | PASS | mocked Anthropic; injection, 413/400, 503, 429, quote verification |
| ASK-05 | `src/pages/Ask.test.jsx`, smoke (mocked /api/ask, refusal, 501 chars) | PASS | |
| RES-01 | `src/data/resources.test.js`, `Resources.test.jsx`, smoke | RED (smoke) | D-03: Resources overflows 360 px |
| SEC-01 | `tests/static.test.mjs` (dist scan) | PASS | `check:secrets` script is not present (devops) |
| SEC-02 | `tests/static-config.test.mjs` | RED (7 tests) | D-02: no `[[headers]]` yet (devops wave 5) |
| SEC-03 | `schema.test.js`, `schema.errors.test.js`, `static.test.mjs` (no dangerouslySetInnerHTML) | PASS | BOUNDS values await security review |
| SEC-04 | `static.test.mjs` (no third-party fetch), smoke (no external requests) | PASS | |
| SEC-05 | `src/data/resources.test.js` (package.json vs list) | PARTIAL | lockfile/audit not run |
| BLD-01 | `tests/static-config.test.mjs` | PASS | build/publish/functions/Node 22/SPA fallback |
| BLD-02 | `npm test` itself | PARTIAL | `check:secrets`, `check:headers` scripts missing (devops) |
| BLD-03 | none | GAP | README deploy steps are a document check |
| BLD-04 | `golden/hashes.test.mjs` (perf, hard limit 1,500 ms) | PARTIAL | Bayview 475 ms single run vs 500 ms budget (no margin); bundle budget not asserted |
| NEG-01 | `golden.test.mjs`, `requirements.test.mjs` (ISLAND_NO_GRID_FORMING) | PASS | |
| NEG-02 | `requirements.test.mjs` (L3 rejected) | PASS | |
| NEG-03 | `reference.test.mjs` (zero at midnight, centroid 11–14 LST) | PASS | |
| NEG-04 | `golden.test.mjs` (#5) | PASS | |
| NEG-05 | `golden.test.mjs` (#4), `property` | PASS | |
| NEG-06 | `property`, `requirements.test.mjs` | PASS | |
| NEG-07 | `reference.test.mjs`, `requirements.test.mjs` | PASS | |
| NEG-08 | `requirements.test.mjs` | PASS | |
| NEG-09 | `golden.test.mjs` (#6), `requirements.test.mjs` | PASS | |
| NEG-10 | `requirements.test.mjs` (BESS_PACK_PRICE) | PASS | |
| NEG-11 | `pipeline.test.mjs`, `reference.test.mjs` | PASS | |
| NEG-12 | `ask.test.mjs`, `static.test.mjs` | PASS | |

## 4. Defect log (at this run)

| ID | Sev | Module | Owner | Evidence | Test |
|---|---|---|---|---|---|
| D-01 | low | `src/engine/index.js` (`import egrid from '../data/egrid2023.json'`) | dispatch-optimization-engineer (index.js), tariff-incentive-analyst (JSON) | plain `node -e "import('./src/engine/index.js')"` throws `ERR_IMPORT_ATTRIBUTE_MISSING`; works only under Vite/Vitest. REQ-ENG-14 says the same module runs in Node 22. Fix: `import egrid from '…json' with { type: 'json' }` (check Vite 7 accepts it) or export the table as a `.js` module. | `static.test.mjs` DEFECT-QA-01 |
| D-02 | high (release gate) | `netlify.toml` | devops-release-engineer | no `[[headers]]`: no CSP, nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options; `check:secrets` and `check:headers` scripts missing. Expected until wave 5. | `static-config.test.mjs` (7 red) |
| D-03 | medium | `src/pages/Resources.jsx`, `src/components/app.css` (`.mg-code`) | frontend-engineer | Playwright at 360 px: scrollWidth 400 vs clientWidth 360, offenders `span.mg-code` (long URLs in Project links). Fix: `overflow-wrap:anywhere` on `.mg-code`. | `tests/e2e/smoke.mjs` |
| D-04 | medium | sample economics / `src/data/sample-site` | dispatch-optimization-engineer, product-manager | Bayview sample NPV −$1.08 M at c076b13 (capex $1.46 M, savings $87.9 k/yr, ITC 0 because FEOC is unattested for BOC 2027); the sample design is never recommended by the engine's own search (wave-3 digest). Not a calculation error; a product/messaging risk. | pipeline run, probe |
| D-05 | low | `src/engine/ingest/` | data-schema-engineer | two CSV parsers: the worker uses `load.js parseLoadCsv` (strict, gaps hard-fail, matches REQ-DAT-02); `ingest/index.js` interpolates gaps ≤ 6 h and is imported by nothing in `src/` (dead code with conflicting semantics). Remove it or wire it after the PM decides. | grep, `requirements.test.mjs` (gap hard-fail passes on the production path) |
| D-06 | medium | `src/engine/index.js` performance | dispatch-optimization-engineer | Bayview `runAnalysis` 475 ms in Node (budget 500 ms, 3 samples 310–475 ms); test only hard-fails at 1,500 ms. | `hashes.test.mjs` perf |
| D-07 | medium | `src/engine/dispatch.js`, `outage.js` | storage-generation-modeler, load-resilience-analyst | `spinning_reserve_fraction` (REQ-ENG-07, 10 %) is a provenance default but is not enforced in islanded hours (wave-3 report). | `it.todo` |
| D-08 | high (finance) | `src/engine/finance.js` | economics-finance-analyst | Elective-pay domestic-content haircut not modelled for tax-exempt owners (all three samples are tax-exempt). Statement, not a tax opinion; a tax advisor must confirm. | `it.todo` |
| D-09 | low | docs vs `incentives.js` | tariff-incentive-analyst, product-manager | domestic-content adder: statute +2 pp at the 6 % base vs docs/07 "+10 pp" (conflict, tier 3). | `it.todo` |

## 5. Run log (this run)

See the QA report for the exact commands and counts. Commands: `cd app && npm test`, `cd app && npm run build`, `cd app && node tests/e2e/smoke.mjs`.

## 6. Conventions

- A fixed defect gets a regression test named after its id (DEFECT-QA-nn or the owner's id).
- Property tests record the seed in the test title; PRNG is mulberry32 only.
- Hash pins change only with a reason in the commit message.
- Incentive, code and safety statements in tests are not legal, tax or engineering sign-off. Qualified reviewers: tax advisor (incentives), AHJ and licensed PE (codes and design).
