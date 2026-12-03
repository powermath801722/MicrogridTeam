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

Status key: **PASS** = automated test(s) green at this run; **PARTIAL** = some ACs automated, gaps listed; **RED** = a QA test fails and the code is wrong (defect id); **GAP** = no automated test; **n/a-v2**.
Builder tests are in `src/…` next to the module (named by file). QA tests are in `app/tests/…`. Status as of the final pass after the wave-4 fix round (main a60bc3e + tests): all 58 REQ and 12 NEG rows have at least one automated test except the two GAP rows below (DAT-04 should, BLD-03 document check).

| REQ | Test file(s) | Status | Notes |
|---|---|---|---|
| ENG-01 | `tests/property/invariants.test.mjs`; `src/engine/time.test.js`, `load.test.js`, `dispatch.test.js` | PASS | 8,760 length, finite; solar-noon DST golden is in `pv-data.test.js` |
| ENG-02 | `tests/crosscheck/reference.test.mjs`, `golden.test.mjs` (pvHourly clip), `src/engine/pv.test.js`, `src/data/pv/pv-data.test.js` | PASS | bundled profiles are synthetic (V); yields inside docs/02 bands |
| ENG-03 | `tests/pipeline.test.mjs`, `tests/pvwatts.test.mjs`, `src/engine/pv.test.js` | PASS | live path mocked only; PVWatts physical-bounds regressions (Zed F3) in `pvwatts.test.mjs` |
| ENG-04 | `tests/acceptance/requirements.test.mjs`, `tests/acceptance/wave5.test.mjs` (CRITICAL_CLIPPED), `src/engine/load.test.js` | PASS | AC4 (unserved kWh/hours reported) via outage tests |
| ENG-05 | `reference.test.mjs` (RTE), `tests/property`, `src/engine/battery.test.js` | PASS | |
| ENG-06 | `reference.test.mjs`, `requirements.test.mjs`, `battery.test.js`, `finance.test.js` (salvage, replacement) | PASS | |
| ENG-07 | `golden.test.mjs` (#4), `property`, `src/engine/genset.test.js` | PARTIAL | spinning-reserve 10 % enforcement deferred to v2 per REQ-ENG-07 (D-07 closed, `it.todo` removed); tank-hours vs NFPA 110 warning in `genset.test.js` |
| ENG-08 | `property`, `requirements.test.mjs`, `genset.test.js` | PASS | |
| ENG-09 | `golden.test.mjs` (#3), `property`, `dispatch.test.js`, `requirements.test.mjs` (ISLAND_NO_GRID_FORMING) | PASS | |
| ENG-10 | `golden.test.mjs` (#2), `requirements.test.mjs` (monotone), `dispatch.test.js` | PASS | |
| ENG-11 | `golden.test.mjs` (#5), `property`, `src/engine/outage.test.js` | PASS | |
| ENG-12 | `golden.test.mjs`, `property`, `pipeline.test.mjs` (caveat) | PASS | |
| ENG-13 | `src/engine/sizing.test.js`, `worker.test.js`, `wave5.test.mjs` (280-candidate Bayview grid, 560 Harbor) | PARTIAL | 3 s browser budget measured by `smoke.mjs` (dashboard 0.4 s incl. engine), not asserted in vitest |
| ENG-14 | `golden/hashes.test.mjs` (re-pinned), `property` (determinism), `static.test.mjs` | PASS | D-01 fixed (engine imports in plain Node 22) |
| ENG-15 | `requirements.test.mjs`, `property` (provenance), `src/data/defaults.test.js` | PASS | |
| ENG-16 | `tests/acceptance/wave5.test.mjs` (REQ-ENG-16 / Grace F-01: AC1 grid + top 5 + Pareto, AC2 warning, AC3 no-regression); `src/engine/sizing.test.js`, `index.test.js` (REG F-01) | PASS | code is `EXISTING_GENSET_REMOVED` (requirements.md says GENSET_REMOVED; wording to fix by product-manager) |
| ENG-17 | `wave5.test.mjs` (AC1 Bayview N-1 0.0329, AC2 not dependent, AC3 proposal claim number = Result field, AC4); `src/engine/index.test.js` (REG F-2), `src/content/copy.test.js`, `Dashboard.test.jsx` | PASS | AC4: engine returns `null` (not "equals the main fraction") when no genset: wording mismatch, product-manager / dispatch-optimization-engineer to align |
| ECO-01 | `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-02 | `golden.test.mjs` (#1, #3), `requirements.test.mjs`, `tariff.test.js` | PASS | |
| ECO-03 | `golden.test.mjs` (#6), `requirements.test.mjs`, `incentives.test.js` | PASS | |
| ECO-04 | `reference.test.mjs`, `requirements.test.mjs`, `incentives.test.js` | PASS | |
| ECO-05 | `golden.test.mjs` (#6/#7), `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-06 | `golden.test.mjs` (#7), `requirements.test.mjs`, `finance.test.js` | PASS | |
| ECO-07 | `reference.test.mjs` (net = avoided − onsite delta; baseline fuel nets out), `requirements.test.mjs` (AC2/AC3 + F-5), `src/engine/emissions.test.js` | PASS | new definition (Ruth F-5) |
| ECO-08 | `pipeline.test.mjs`, `src/content/copy.test.js`, smoke | PASS | |
| ECO-09 | `wave5.test.mjs` (AC1 zero shield + proposal sentence, AC2 taxable shield, AC3 ITC_ELECTIVE_PAY_DC_VERIFY ≥ 1 MWac and absent below / taxable, AC4 default+source); `finance.test.js`, `incentives.test.js`, `src/pages/fixround.test.jsx` (form input) | PASS | D-08 todo converted to the warning test; the rule itself stays unverified [V] (tax advisor) |
| DAT-01 | `src/pages/Study.test.jsx`, `studyModel.test.js`, `fixround.test.jsx`; smoke (labels) | PARTIAL | keyboard-only completion not automated |
| DAT-02 | `requirements.test.mjs` (through worker `parse_csv`), `src/engine/load.test.js`, `ingest.test.js`, `worker.test.js` | PARTIAL | AC4 (zero network from file select to results in a browser) not run |
| DAT-03 | `pipeline.test.mjs` (Bayview ±2 %; AC3 reworded banner/proposal text, old phrase asserted absent; tampa-outpatient-real: annual kWh/peak/critical and hourly values equal docs/artifacts/real CSV, tariff equals GSD JSON, independent bill-before, survival/N-1/warnings), `golden/hashes.test.mjs` (4 pins), `sample-site.test.js`, smoke | PASS | AC3 wording follows the PM's updated requirement; load tier label for the real site is still `synthetic` (modelled) |
| DAT-04 | none found | GAP | should-priority; owner frontend-engineer |
| DAT-05 | `wave5.test.mjs` (AC1 single parser static check, AC2 missing hour row-numbered, AC3 15-min averaging, AC4 formula neutralising, AC5 CRITICAL_CLIPPED); `ingest.test.js`, `worker.test.js` | PARTIAL | AC1: `load.js` still exports an unused `parseLoadCsv` (dead code, not reachable from the worker); owner load-resilience-analyst to delete |
| DASH-01 | `src/charts/Dashboard.test.jsx`, smoke | PASS | |
| DASH-02 | `Dashboard.test.jsx`, smoke (18 svg) | PASS | |
| DASH-03 | `Dashboard.test.jsx`, smoke (tables) | PASS | jsdom axe only |
| DASH-04 | smoke (first run 0.4 s incl. engine) | PARTIAL | what-if re-run speed not asserted |
| PRO-01 | `Proposal.test.jsx`, `pipeline.test.mjs`, smoke | PASS | |
| PRO-02 | `src/proposal/pricing.test.js` | PASS | |
| PRO-03 | `pricing.test.js`, `format.test.js` | PASS | |
| PRO-04 | `pipeline.test.mjs`, `copy.test.js` | PASS | |
| PRO-05 | `Proposal.test.jsx` (print spy), smoke (`page.pdf()` in print media: PDF size, warnings section, disclaimer, controls hidden, no banned phrase) | PASS | PDF text checked with `pdftotext`; visual layout is a human check |
| PRO-06 | `tests/acceptance/wave5-ui.test.jsx` (AC1-AC4 on the real Bayview Result); `wave5.test.mjs` (stamp/warn items); smoke (warnings in browser and PDF); `Proposal.test.jsx`, `copy.test.js` | PASS | |
| ASK-01..04 | `tests/ask.test.mjs` | PASS | mocked Anthropic; injection, 413/400, 503, 429, quote verification; rate limit before the access-code gate |
| ASK-05 | `src/pages/Ask.test.jsx`, smoke (mocked /api/ask, refusal, 501 chars) | PASS | |
| ASK-06 | `tests/acceptance/wave5.test.mjs` (AC1-AC6); `tests/ask.test.mjs` ("REG Zed-F2", "REG Viktor-F-9") | PASS | |
| RES-01 | `src/data/resources.test.js`, `Resources.test.jsx`, smoke | PASS | D-03 fixed (360 px no overflow) |
| SEC-01 | `tests/static.test.mjs` (dist scan), `tests/security.test.mjs` | PASS | `scripts/scan-secrets.mjs` exists |
| SEC-02 | `tests/static-config.test.mjs` | PASS | D-02 fixed by devops (headers in `netlify.toml`); `check:headers` script exists |
| SEC-03 | `schema.test.js`, `schema.errors.test.js`, `schema.wave4.test.js`, `static.test.mjs` | PASS | BOUNDS values await security review |
| SEC-04 | `static.test.mjs` (no third-party fetch), smoke (no external requests) | PASS | |
| SEC-05 | `src/data/resources.test.js` (package.json vs list), `scaffold.smoke.test.jsx` (exact pins) | PARTIAL | lockfile/audit not run |
| SEC-06 | `tests/acceptance/wave5-ui.test.jsx` (AC1 position, AC3 content); `src/pages/fixround.test.jsx`; smoke (Ask page) | PASS | AC2 is the component test itself |
| BLD-01 | `tests/static-config.test.mjs` | PASS | build/publish/functions/Node 22/SPA fallback |
| BLD-02 | `npm test` itself, `npm run build`, smoke script | PARTIAL | `check:secrets` / `check:headers` exist; `npm run check` not part of this QA run |
| BLD-03 | none | GAP | README deploy steps are a document check |
| BLD-04 | `golden/hashes.test.mjs` (perf, best of 5, hard limit 1,500 ms) | PARTIAL | Bayview best 295 ms vs 500 ms budget; bundle budget not asserted |
| NEG-01 | `golden.test.mjs`, `requirements.test.mjs`, `wave5.test.mjs` (ISLAND_NO_GRID_FORMING, grid_forming) | PASS | |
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

| ID | Sev | Status | Owner | Evidence / note |
|---|---|---|---|---|
| D-01 | low | CLOSED | tariff-incentive-analyst / dispatch-optimization-engineer | engine imports in plain Node 22 (DEFECT-QA-01 test green) |
| D-02 / DEFECT-QA-02 | high (release gate) | CLOSED | devops-release-engineer | `[[headers]]` present; `static-config.test.mjs` green; `check:headers` script exists |
| D-03 | medium | CLOSED | frontend-engineer | smoke 360 px: scrollWidth = clientWidth = 360 on all six routes |
| D-04 | medium | OPEN (human) | product-manager | Bayview sample NPV is negative and the sample is not the engine's recommendation: messaging decision, not a calculation error |
| D-05 | low | CLOSED (residual) | load-resilience-analyst | worker uses the one strict parser; unused `parseLoadCsv` remains in `src/engine/load.js` (dead code) |
| D-06 | medium | CLOSED | dispatch-optimization-engineer | Bayview runAnalysis best of 5 = 295 ms (budget 500 ms) |
| D-07 | medium | DEFERRED to v2 | dispatch-optimization-engineer | spinning reserve not enforced; REQ-ENG-07 defers it; `it.todo` removed |
| D-08 | high (finance) | MITIGATED | tariff-incentive-analyst | elective-pay domestic-content rule is not applied; warning `ITC_ELECTIVE_PAY_DC_VERIFY` is tested (REQ-ECO-09 AC3); tax advisor must confirm |
| D-09 | low | OPEN (human) | tariff-incentive-analyst, product-manager | domestic-content adder: statute +2 pp at the 6 % base vs docs/07 "+10 pp"; `it.todo` kept; tax advisor to confirm |
| D-10 | low | OPEN | product-manager | requirements.md names `GENSET_REMOVED` (engine: `EXISTING_GENSET_REMOVED`) and says N-1 "equals the main fraction" when there is no genset (engine: `null`) |
| D-11 | low | OPEN | frontend-engineer / architect | `src/pages/Resources.test.jsx` (1.4 s) and `src/charts/Dashboard.test.jsx` axe checks run on the 5 s default timeout; QA cannot edit `src/`; recommend `testTimeout: 20000` in `vitest.config.js` (or per-test 30000) |

## 5. Run log (this run)

Commands: `cd app && npm test`, `cd app && npm run build`, `cd app && node tests/e2e/smoke.mjs` (starts and stops its own `vite preview`). Golden hashes re-pinned after the fix round (reason recorded in `tests/golden/hashes.test.mjs`).

2026-12-02 (Tampa sample): 4th golden pin `tampa-outpatient-real` added after sanity checks (load 795,853.15 kWh, peak 227.36 kW, rate 0.04403, bill-before $94,863.81 = independent gross $95,203.83 less genset-served kWh $340.02, survival 1.0, N-1 0.9112, 8 warnings). Banner/proposal wording tests updated.

2026-12-03 (v1-feedback round): the 15 items of `docs/v1-feedback.md` are verified in section 7. Golden hashes re-pinned for all 4 sites after a worktree-at-HEAD comparison proved zero numeric change (provenance row 42 `assumptions.capex.bess_fire_fraction_outdoor`, `finance.itc.deadline_banner` flag + `ITC_SOLAR_DEADLINE_BANNER` warning (red-team F-1), `labels.load_source_label`, Tampa tier label 'synthetic' -> 'modelled'); reasons are in the header of `tests/golden/hashes.test.mjs`. Superseded v1 assertions amended: pipeline "mandatory caveats" (survival caveat now `sectionCaveats.resilience`, #8), pipeline Tampa tier label (#9/#13), wave5 REQ-ENG-17 AC2 (N-1 claim shown whenever a generator exists, #6; the SPOF-warning-absent assertion is kept), `tests/e2e/smoke.mjs` (4 sample sites; screening wording; Proposal ready-selector). Smoke (incl. `page.pdf()`) runs in this container: 40/40. Pipeline Tampa warnings list gained `ITC_SOLAR_DEADLINE_BANNER`; exec-summary survival claims carry only the F-4 pointer caveat (Resilience claims none); emissions table caption is "Emissions by method (tonnes CO2e per year)" (F-6).

## 6. Conventions

- A fixed defect gets a regression test named after its id (DEFECT-QA-nn or the owner's id).
- Property tests record the seed in the test title; PRNG is mulberry32 only.
- Hash pins change only with a reason in the commit message.
- Incentive, code and safety statements in tests are not legal, tax or engineering sign-off. Qualified reviewers: tax advisor (incentives), AHJ and licensed PE (codes and design).

## 7. v1-feedback (docs/v1-feedback.md) -> tests

Acceptance file: `tests/acceptance/v1-feedback.test.mjs` (real Tampa Result -> `buildProposalCopy` -> render of `Proposal`). Test titles start `REG v1-feedback #N`.

| # | Item | Acceptance test (tests/acceptance/v1-feedback.test.mjs) | Other tests | Status |
|---|---|---|---|---|
| 1 | Solar deadline text binding, no "No solar deadline banner" | #1, #1b (BOC before 2026-07-04) | `copy.test.js` | PASS |
| 2 | Codes list matches fixed engine | #2 | `codes.test.js` | PASS |
| 3 | Both BESS fire fractions shown | #3 | `defaults`/normalize tests, golden pins | PASS |
| 4 | Cost basis vs proposed price labelled | #4 | `Proposal.test.jsx` | PASS |
| 5 | "at least 336 hours" at the cap | #5 | `copy.test.js` | PASS |
| 6 | N-1 91.1 % shown with a generator | #6 | `wave5.test.mjs` REQ-ENG-17 AC2 (amended), AC3 | PASS |
| 7 | Screening text once on cover (+1 line in Assumptions) | #7 | smoke | PASS |
| 8 | Resilience caveat once | #8 | `pipeline.test.mjs` mandatory caveats (amended) | PASS |
| 9 | No "[synthetic]"; tier shown once | #9 | pipeline Tampa tier (amended) | PASS |
| 10 | Six engineering studies listed once | #10 | `Proposal.test.jsx` | PASS |
| 11 | "Prepared for" Not specified | #11 | `ProposalPage.test.jsx`, smoke | PASS |
| 12 | 0.000035 shown; no "not shown" status | #12 | `format.test.js` | PASS |
| 13 | Modelled tier for uploads | #13 (engine/schema half) | `Study.test.jsx`, `studyModel.test.js`, `load.test.js`, `schema.v1feedback.test.js` | PASS |
| 14 | Emissions table 3 rows | #14 | `Proposal.test.jsx` | PASS |
| 15 | Privacy paragraph once on Resources | #15 (proposal side) | `Resources.test.jsx` REG #15 | PASS |

Observations (not failures): the load-tier label also appears a second time inside the single Assumptions screening line; the cover shows it once.
