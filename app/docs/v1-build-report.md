## MicrogridTeam build report

Microgrid Feasibility Studio v1.0.0. Written by Maya (orchestrator, ORC-0) from the labelled agent reports. Knowledge base for `orchestrator`: empty (README and INDEX only); work proceeded from `docs/`. Not legal, tax or engineering sign-off: the qualified reviewers are a tax advisor (incentives), the AHJ and a licensed PE (codes and design).

**What was built:** (58 REQ-ENG..BLD plus 12 NEG requirements in `app/docs/requirements.md`)

- **Requirements and architecture.** Numbered requirements with acceptance criteria: 58 REQ (ENG 17, ECO 9, DAT 5, DASH 4, PRO 6, ASK 6, RES 1, SEC 6, BLD 4) plus NEG-01..12 (Nadia). Stack decision and ADRs 0001-0004: Vite 7, React 18.3.1, react-router 7, Vitest 5, hand-rolled SVG charts, print-to-PDF, Netlify Functions (Rosa). ADR 0002 holds the contracts. ADR 0004 holds the fix-round contract changes.
- **(a) Deterministic 8,760-hour engine, REQ-ENG-01..17.**
  - PV hourly model: bundled profiles are a synthetic fallback labelled V. Opt-in live PVWatts is mocked only (Kai).
  - Load and the 8,760-start outage simulation, with survival-vs-duration curve and grid-forming handling (Amara).
  - Battery and genset models (Henrik). Dispatch, sizing search, worker and `runAnalysis` (Ingrid).
  - Fix-round additions (Ingrid, Amara, Henrik): existing emergency genset never dropped by sizing, N-1 survival without the genset, single-point-of-failure flag, NFPA 110 tank check (V).
- **(b) Economics, REQ-ECO-01..09.**
  - Tariff bills, 48E incentive date gates and eGRID emissions, net of on-site genset change (Elena).
  - Nominal cash flows with NPV, IRR, payback, LCOE, MACRS and ITC, tax-exempt owners via elective pay, BESS replacement with salvage, stale-benchmark and PV price-floor warnings (Ben).
- **(c) Site data, REQ-DAT-01..05.** Questionnaire, one CSV parser (strict mode: gaps are hard failures; DST, kWh and formula neutralising handled), 3 built-in sample sites, 41 sourced defaults (Sam, Jonah). REQ-DAT-04 local persistence was not delivered (see backlog).
- **(d) Results dashboard, REQ-DASH-01..04.** 7 accessible SVG charts with data tables, N-1 KPI and single-point-of-failure banner, on-site emissions before/after/change (Mei, Jonah).
- **(e) Proposal, REQ-PRO-01..06.** Branded proposal page, print-to-PDF stylesheet, pricing rules (markup 15 %, contingency 0-30 %, rounding), warnings section and cover stamp, codes filtered by design, plain-language claims each tied to a result key, tier and caveat, with banned phrases (Oscar, Claire, Grace).
- **(f) Cited Q&A, REQ-ASK-01..06.** Netlify Function reading `ANTHROPIC_API_KEY` server-side only: BM25 retrieval over docs/ chunks, forced structured output, server-side verbatim quote verification, answer-text verification, refusals, size caps, rate limit before the access-code gate (Ravi, Jonah).
- **(g) Resources page, REQ-RES-01.** Test and package versions and the sources list (Jonah).
- **(h)/(i) Security and build, REQ-SEC-01..06, REQ-BLD-01..04.** `netlify.toml` with headers, `scan-secrets` and `check-headers` scripts, GitHub Actions CI, README deploy steps (Diego). Security tests and `app/docs/security.md` (Viktor). Codes checklist and content (Grace). Golden-scenario and acceptance tests, test plan (Hana).

**What was verified:**

- `npm test` (re-run by me): 49 files passed, 1103 tests passed, 2 todo (1105 total). The count varies slightly (1103-1117) with dist-dependent security tests.
- Main-session gate on a clean `npm ci`:
  - `npm run build` passes.
  - `npm run check` passes: scan-secrets over 101 files with no findings, and check-headers OK.
  - `npm audit --omit=dev` reports 0 vulnerabilities.
  - `scripts/team/validate.py` prints PASS.
  - `dist/` contains no server-index sentinel and no `sk-ant` pattern.
- Playwright smoke test (Hana): 40/40 pass, including 360 px width on 6 routes and a `page.pdf()` print check.
- Wave-3 state: 597 tests. Wave-4 review state: 943 passed / 7 failed (DEFECT-QA-01 Node JSON import; DEFECT-QA-02 six tests for missing headers). Both defects fixed.
- Wave-4 review (Hana, Viktor, Grace, Ruth, Zed) findings all have a recorded disposition. Each fix has a regression test, and golden hash pins were re-pinned by QA after the intended changes were verified.
- Performance: Bayview full run was about 475 ms against a 500 ms budget before the fix round, and the bisection was then made faster with bit-identical results. Browser timing was not measured.
- Not verified: live Anthropic and live PVWatts calls (mocks only); the IRS elective-pay domestic-content rule and NREL ATB values (hosts unreachable from the session).

**Conflict log:** conflict → positions → resolution → precedence tier

1. Existing emergency genset: sizing offered "none" (Ingrid's shortcut) vs Grace F-01 (never remove life-safety backup) → D1, sizing always keeps the genset and warns if a user design removes it (EXISTING_GENSET_REMOVED) → tier 1 (life safety).
2. Two CSV parsers (load.js and ingest) with differing gap rules vs REQ-DAT-02 hard fail → D2, single ingest parser in strict mode with CRITICAL_CLIPPED carried; dead parser removed → tier 2 (math correctness).
3. Survival 100 % that depends on one genset: Ruth F-2 vs the headline figure → D4, N-1 survival and GENSET_SINGLE_POINT_OF_FAILURE disclosed → tier 1/2.
4. Domestic content: statute (+2 pp at 6 % base) vs docs/07 "+10 pp" → D3, statute applied, docs imprecision logged for humans (H-2). The elective-pay ≥1 MWac rule is unverified, so a warning (ITC_ELECTIVE_PAY_DC_VERIFY) is shown instead of a calculation → tier 3 (tax accuracy).
5. After-tax savings (Ben) vs the literal docs/07 §7.3 list that leaves savings untaxed → after-tax kept, documented in the ADR → tier 3.
6. Finance and emissions: spurious genset-test fuel credit (Ruth F-9, F-5) → test runs at building load, baseline fuel passed to emissions, LCOE genset delta clamped ≥ 0 → tier 3/2.
7. Gap handling: Sam interpolated gaps ≤ 6 h vs REQ-DAT-02 → strict default (D2) → tier 2.
8. Secret and abuse handling: rate limiter after the access-code gate and trust of arbitrary IP headers (Viktor F-6, Zed F7) → limiter first, trusted IP header only → tier 4.
9. Usability vs safety copy: warnings appear next to claims and on the cover stamp even though they make the proposal less persuasive (Ruth F-1) → included → tier 3 over tier 5.
10. Schedule vs verification: IRS and ATB hosts unreachable → V placeholders and warnings, not invented values → tier 3 over tier 6.
11. Spinning reserve in islanded hours (Hana D-07): enforcement in dispatch and outage vs scope → deferred to v2 (V2-15) with a design note; not enforced in v1 → tier 2 deferral, disclosed. This one needs human acceptance.
12. Golden hash pins changed by intended fixes: QA owns `tests/`, so engineers reported changes and Hana re-pinned after verification → process resolution.

**Human decisions needed:**

- **Deploy itself.** Nobody deploys. A human connects the repository in Netlify (base `app`, per `netlify.toml`) and pushes or merges to `main`. Steps are in `app/README.md`.
- **API-key setup.** In Netlify environment variables, set `ANTHROPIC_API_KEY` (required for Q&A; the function returns 503 when it is missing), `NREL_API_KEY` (optional, for live PVWatts) and `ACCESS_CODE` (optional gate, constant-time compared). Keys are read only in Functions. Run the smoke checks after deploy.
- **H-1.** Tax advisor review of D3 (domestic content and the elective-pay rules).
- **H-2.** Correct the docs/07 "+10 pp" domestic-content imprecision (humans own `docs/`).
- **H-3.** Bayview economics messaging. The best design on the sample site is keeping the existing genset only. The sample design has an NPV of about -$0.8M to -$1.1M on illustrative inputs. Decide how the sample is presented.
- **H-4.** Contingency cap (30 %) and markup cap (15 %) are the team's assumptions.
- **H-5.** HSTS `includeSubDomains`.
- **H-6.** Whether to remove `blob:` from `worker-src`. Doing so requires a worker-bundling change.
- **Network-dependent verification.** Someone with network access must verify the IRS elective-pay FAQ for domestic content at ≥1 MWac, and the NREL ATB values for BESS replacement and PV price assumptions, then replace the V placeholders and the ITC_ELECTIVE_PAY_DC_VERIFY warning.
- **Risk acceptance.** Accept or reject the spinning-reserve deferral (V2-15) and live-API-calls-tested-with-mocks-only.
- **Professional review.** Incentive, code and safety statements need tax, AHJ and PE sign-off before any proposal is sent to a client.

**Left for the next version:** prioritized backlog

1. P1: Verify and implement the elective-pay domestic-content rule (needs irs.gov); replace V placeholders with ATB-sourced BESS replacement and PV price assumptions (needs the ATB host).
2. P1: Live smoke tests with real `ANTHROPIC_API_KEY` and `NREL_API_KEY` in a staging deploy.
3. P1: Enforce `spinning_reserve_fraction` in islanded hours consistently in dispatch and outage (V2-15).
4. P2: Real PVWatts profiles in the bundle in place of synthetic fallbacks (currently ±10-15 % annual, V).
5. P2: Genset fail-to-start reliability (Monte Carlo) for survival figures.
6. P2: REQ-DAT-04 local persistence of sites and designs.
7. P2: Measure browser timing for the Bayview run and keep the 500 ms budget.
8. P3: Cambium marginal emissions; OpenEI URDB tariffs; REopt cross-check.
9. P3: Remove `blob:` from `worker-src` (H-6) and re-evaluate CSP.
10. P3: Rebuild docs index and extend Q&A evaluation set.

**Agents consulted:**

- `product-manager` (Nadia): 58 REQ plus NEG, D1-D4 and H-1..H-6, trace table, release notes.
- `systems-architect` (Rosa): stack, ADRs 0001-0004, test timeout.
- `pv-resource-modeler` (Kai): PV model, PVWatts function hardening.
- `load-resilience-analyst` (Amara): load and outage.
- `storage-generation-modeler` (Henrik): battery, genset, NFPA 110 tank check.
- `dispatch-optimization-engineer` (Ingrid): dispatch, sizing, worker, runAnalysis, D1/D2/D4 fixes.
- `economics-finance-analyst` (Ben): finance.
- `tariff-incentive-analyst` (Elena): tariffs, incentives, emissions.
- `data-schema-engineer` (Sam): schema, ingest, defaults, samples.
- `backend-citation-engineer` (Ravi): Q&A function and index.
- `frontend-engineer` (Jonah): pages and routes.
- `charts-dashboard-engineer` (Mei): charts.
- `proposal-export-engineer` (Oscar): proposal and PDF.
- `proposal-copywriter` (Claire): claims copy.
- `qa-test-engineer` (Hana): golden and acceptance tests, Playwright, re-pinning.
- `security-privacy-engineer` (Viktor): security tests and review.
- `codes-standards-reviewer` (Grace): codes checklist and content.
- `red-numbers-auditor` (Ruth) and `red-app-attacker` (Zed): adversarial review.
- `devops-release-engineer` (Diego): netlify.toml headers, scripts, CI, README.
- Theo (`meta-agent`): added the ADR 0002 file-ownership rows to the team spec in wave 3. Not called in v1: Leo (`ux-designer`), Pip (`ci-gatekeeper`), Iris (`evidence-librarian`).

**Process notes**

- Early waves (requirements, architecture and the wave-3 builders) ran the agents as general-purpose helpers that loaded their own definition files, because of a session agent-registry issue. The red team's read-only tool restriction was therefore enforced only from wave 4 on. Builders in the early waves were bound by their owned paths by instruction, not by tool-level enforcement.
- The first planning pass came from a different orchestrator, Experts21's Ada, working from MicrogridTeam's CLAUDE.md rather than from this repository's own orchestrator definition. This report and the final synthesis were written by Maya, the MicrogridTeam orchestrator, working from the agents' digested reports. I did not re-run each agent. I re-ran `npm test` once and checked requirement counts and release notes against the repository.
