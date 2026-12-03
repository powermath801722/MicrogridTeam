## MicrogridTeam build report

Microgrid Feasibility Studio v2.0.0 (the v1 to v2 feedback round). Written by Maya (orchestrator, ORC-0) from the labelled agent reports. Input: `app/docs/v1-feedback.md` (15 items from the owner's review of the live Tampa real-data sample and its 24-page PDF). Knowledge base for `orchestrator`: empty (README and INDEX only); work proceeded from `docs/`. Not legal, tax or engineering sign-off: the qualified reviewers are a tax advisor (incentives), the AHJ and a licensed PE (codes and design).

**What was built:** all 15 items fixed, each with a `REG v1-feedback #N` test. Requirements are REQ-V2-01..15 in `app/docs/requirements.md` §9 (Nadia).

Contradictions and stale statements

| # | Fix | Owner | REG test |
|---|---|---|---|
| 1 | Incentives sentence and solar claim caveat now come from one `solarDeadlineText`, keyed on begin-construction vs 2026-07-04 [S26 H, S27 H]. "No solar deadline banner applies" is gone. Wave 3: `deadline_banner` is true when the solar basis > 0 and begin-construction is after 2026-07-04 or missing/invalid, whatever the FEOC status or rate (no rate or amount changed). The box and paragraph show the deadline once. | Claire (`copy.js`), Elena (`incentives.js`), Oscar (`Proposal.jsx`) | `copy.test.js`, `incentives.test.js` (BOC boundary table), `Proposal.test.jsx`, `tests/acceptance/v1-feedback.test.mjs` |
| 2 | Codes list matches the engine: CS-12 generator never removed by the sizing search (a user-entered design without it is simulated but flagged); CS-14 tank checked when a NFPA 110 Class is entered, not checked by default; CS-07 fire cost line for both sitings. Editions: NFPA 855-2026 [S08/S09 H], NEC 2026 (articles V), NFPA 110 edition V [S51]. | Grace (`codes.js`, `codes-checklist.md`) | `codes.test.js` REG #2a-#2d |
| 3 | Indoor fire fraction relabelled; new optional `bess_fire_fraction_outdoor` 0.03 (user, V; S08 supports the requirement, not the number). `normalizeAssumptions` had been dropping the outdoor key, so finance always used its constant; the value now flows through. Optional, for back-compat. | Sam (`defaults.js`, `schema.js`) | schema and defaults tests, REG #3 |
| 4 | "Engine cost basis (used for NPV)" vs proposed price, plus `costBasisNote` (cost basis, markup and contingency; NPV uses the cost basis). | Claire | `copy.test.js` |
| 5 | "at least 336 hours (the longest outage simulated)" when the worst start equals `MAX_OUTAGE_H`. | Claire | `copy.test.js` |
| 6 | Single-failure (N-1) survival shown whenever a generator exists. Worded "single-failure check" because a no-digit-literals test rejects "N-1". | Claire | `copy.test.js`, acceptance test (91.1 % on Tampa) |

Clutter and repetition

| # | Fix | Owner | REG test |
|---|---|---|---|
| 7 | `screeningLine` once: one cover banner plus one Assumptions line. | Claire, Oscar | `copy.test.js`, `Proposal.test.jsx` |
| 8 | Resilience caveat once, as `sectionCaveats.resilience` under the Resilience heading. | Claire, Oscar | same |
| 9 | `[synthetic]` tag removed from claims; `dataTier` shown once. Label is "modelled (public NREL data)" only when `labels.load_source_label` matches NREL, else "modelled (public or simulated data)", with "Load source: ..." appended. | Claire, Oscar, Ingrid (`result.labels.load_source_label`, at most 200 chars) | same, plus a dispatch REG test |
| 10 | `engineeringStudies` list (protection coordination, arc-flash, short-circuit, stability, interconnection impact, structural) rendered once. | Claire, Oscar | same |
| 11 | "Prepared for" shows "Not specified"; `ProposalPage.jsx` no longer defaults it to the site name. | Oscar, Jonah | `Proposal.test.jsx`, page tests |

Data display

| # | Fix | Owner | REG test |
|---|---|---|---|
| 12 | `formatAssumptionValue` keeps 0.000035. Status from `SOURCE_STATUS_ALL` (taken from docs/sources.md, e.g. S18 M, S35 H); fallback "not rated", never "not shown". | Oscar, Jonah (`resources.js`) | `format.test.js`, `resources.test.js` |
| 13 | New load tier `'modelled'` (screening, numerics identical). Schema accepts it; L3/L4 still rejected. Study upload offers L1, L2 and modelled; banner and `tierOf` updated. Tampa sample is `modelled`, with source label "Modelled from NREL public data (ComStock) [S57] ...". Bayview stays `synthetic`. | Sam, Amara (`load.js`), Jonah | schema, load and Study tests |
| 14 | Emissions table has 3 rows: location-based, avoided (non-baseload), on-site generator change. "not available" when avoided is missing; the grid average is never substituted. Caption "Emissions by method", "Three figures". | Claire, Oscar | `copy.test.js`, `Proposal.test.jsx` |
| 15 | Privacy section removed from the Resources page body; the footer keeps the note once. | Jonah | `Resources.test.jsx` |

**Other changes:** `requirements.md` REQ-ENG-04 AC1 and REQ-ENG-17 AC2 struck through as superseded. `release-notes.md` has the v2.0.0 "What changed from v1 to v2" and known limits (Nadia). `security.md` §7a (Viktor). `test-plan.md` updated (Hana). `smoke.mjs` was stale (3 sites, old wording) and was fixed.

**What was verified:**

- Main-session gate (run after all waves): `npm run check` passes with 52 files, 1212 tests passed, 2 todo. Build OK, secret scan OK (104 files), headers OK. `scripts/team/validate.py` prints PASS.
- Playwright smoke (Hana): 40/40, including `page.pdf()` and 360 px width.
- Acceptance: new `tests/acceptance/v1-feedback.test.mjs`, 18 tests on the real Tampa Result and the rendered Proposal. All 15 items verified.
- Numeric diff, HEAD vs final via git worktree, all 4 sites: every numeric field is identical (Ingrid separately diffed 460,141 numbers). The only non-label changes are `deadline_banner` false to true (intended, F-1) and Tampa `load_tier` to modelled.
- Goldens: 4 re-pinned by QA after the diff above, with reasons recorded in the file (bayview 9b79150a..., harbor 30a7db24..., riverside 072f984e..., tampa 6ebc6006...). Superseded tests were amended citing #6, #8, #9, #13, F-1 and F-4, with no loosening.
- Red-team numbers review (Ruth) recomputed the Tampa numbers, all matching: cost basis $1,479,475; price $1,701,400; NPV -$1,021,339 at 7 %; IRR -2.5 %; bills $94,864 to $27,141; single-failure survival 91.1 %; location-based 280.6 to 119.6 t; avoided 234.6 t; on-site change 0; net 234.6 t; fire protection 0.03 x 550,000 = $16,500. All mandatory caveats still render.
- Security review (Viktor): no high or medium issues. Tier allow-list holds; the outdoor fraction is bounds-checked (NaN, Inf and strings rejected); "Prepared for" capped at 200 characters and escaped; no secrets in `dist/`. Low F-v2-1 (non-string tier) and info F-v2-2 (echo length) were fixed in wave 3 with a REG test.
- Not verified: live Q&A and live PVWatts (not exercised in the review); Netlify redeploy (human push).

Red-team findings and disposition

| Finding | Severity | Disposition |
|---|---|---|
| F-1 `deadline_banner` false for Tampa because FEOC blocks the rate, so the Dashboard was silent | Medium | Fixed (Elena) |
| F-2 CS-12 "never removes" contradicts user-entered designs | Medium | Fixed (Grace) |
| F-3 modelled text hard-codes NREL | Medium | Fixed (Claire, Ingrid) |
| F-4 exec-summary survival claim lacks a nearby caveat | Medium | Fixed (Claire) |
| F-5 NPV note omits contingency | Medium | Fixed (Claire); NPV at the proposed price goes to the backlog |
| F-6 emissions caption and "two methods" | Low | Fixed (Oscar, Claire) |
| F-7 outdoor fire note | Low | Fixed (Claire) |
| F-8 "at least" test compares to a constant, not the actual cap (latent) | Low | Backlog |
| F-9 CS-14 default wording | Low | Fixed (Grace); the UI input for a NFPA 110 Class is backlog |
| F-10 Economics savings claim lacks the upper-bound note | Low | Fixed (Claire) |
| F-11a isolation $0 line | Low | Fixed ("included in controls", Oscar) |
| F-11b "real" in the site name | Low | Backlog |
| Pre-existing, out of scope: year-25 BESS replacement with salvage; exports credited at the retail energy rate; 2018 load weather vs a synthetic TMY PV profile | Info | Unchanged |

**Conflict log:** conflict → positions → resolution → precedence tier

1. Item 13, new `modelled` tier vs relabelling `synthetic` → a new tier lets an upload be labelled truthfully, and nothing numeric reads the tier, so results are identical and the goldens move only for label strings → tier 2 (honest engineering inputs and labels), then tier 5 (usability).
2. Item 1, copy keyed on the engine flag vs the caveat keyed on dates → both derive from `solarDeadlineText` (dates). Then the flag itself was corrected (F-1) so the Dashboard agrees → tier 3 (tax accuracy).
3. CS-12 "never removes" (Grace) vs user-entered designs without the generator (Ruth F-2) → wording limited to the sizing search; a user design without it is simulated but flagged → tier 1 (life safety).
4. Item 3, outdoor fire fraction ignored by finance (found by Sam: `normalizeAssumptions` dropped the key) → pass-through added, optional field, so older inputs still validate → tier 2.
5. Item 9, "modelled (public NREL data)" label vs uploads from other sources (Ruth F-3) → NREL wording only when the source label matches (my decision) → tier 2.
6. Item 6 wording "N-1" vs the no-digit-literals test → "single-failure check" → tier 5, with the test left intact.
7. NPV at the cost basis vs at the proposed price (Ruth F-5) → NPV stays at the cost basis, the note says so, and NPV at the price is a backlog product decision → tier 3.
8. Golden pins changed by intended fixes → engineers reported, Hana verified the numeric diff and re-pinned → process resolution.
9. Readability (fewer caveats) vs honesty: caveats were deduplicated, not removed. Each mandatory caveat still renders once → tier 3 over tier 5.

**Human decisions needed:**

- **Push to main.** Nobody deploys. The main session commits after this report; a human push to `main` triggers the Netlify redeploy. Then run the smoke checks on the live site.
- **D-v2-1 (decided by the owner, 2026-12-03: accepted).** Accept the `modelled` tier (precedence tier 2), including the Tampa sample moving to `modelled` and 4 re-pinned goldens (label-only, per QA's numeric diff).
- **D-v2-2 (decided 2026-12-03: the owner delegated the choice; done in v2.1).** The proposal's headline NPV, IRR and payback are at the proposed price the customer pays; the engine cost-basis NPV is shown for reference. See §v2.1 below.
- **D-v2-3.** The requirements.md:450 and docs/07 wording of the deadline banner is narrower than the F-1 behaviour (humans own `docs/`).
- **Carried from v1:** H-1 (tax advisor review of domestic content and elective pay), H-2 (docs/07 "+10 pp"), H-3 (Bayview economics messaging), H-4 (contingency and markup caps), and spinning reserve acceptance (V2-15).

**Left for the next version (v3):**

1. Spinning reserve in islanded hours (V2-15) and the remaining `v1-build-report.md` backlog.
2. v1 security findings F-1..F-9, notably medium F-1 (no privacy warning on the Ask page).
3. ~~NPV at the proposed price (D-v2-2).~~ Done in v2.1.
4. NFPA 110 Class input in the UI (F-9), so the tank check is reachable without editing inputs.
5. F-8: compare the "at least" test to the actual simulation cap, not a constant.
6. F-11b: "real" in the Tampa site name.
7. Add the Playwright smoke test to CI (`devops-release-engineer`).
8. Make `source_label` required or optional consistently (the null path is helper-only).
9. Low QA note: the Assumptions line repeats the tier label.
10. Live Q&A and live PVWatts verification. Pre-existing modelling items: year-25 replacement with salvage, export credit at the retail rate, 2018 load weather vs the synthetic TMY PV profile.

**Agents consulted:**

- `proposal-copywriter` (Claire): items 1, 4-10, 14; wave 3 F-3..F-7, F-10.
- `proposal-export-engineer` (Oscar): items 7-12, 14; wave 3 F-6, F-1 rendering, F-11a.
- `codes-standards-reviewer` (Grace): item 2; wave 3 F-2, F-9.
- `data-schema-engineer` (Sam): items 3, 13 (schema and sample).
- `load-resilience-analyst` (Amara): item 13 (`load.js`); wave 3 F-v2-1 and F-v2-2.
- `frontend-engineer` (Jonah): items 11, 12, 13, 15.
- `product-manager` (Nadia): REQ-V2-01..15, release notes.
- `security-privacy-engineer` (Viktor): security review, REG tests, `security.md` §7a.
- `red-numbers-auditor` (Ruth): numbers and claims review, F-1..F-11.
- `tariff-incentive-analyst` (Elena): wave 3 F-1 engine flag.
- `dispatch-optimization-engineer` (Ingrid): wave 3 `labels.load_source_label` and the 460,141-number diff.
- `qa-test-engineer` (Hana): acceptance tests, numeric diff, 4 golden re-pins, smoke 40/40.

## v2.1 (2026-12-03): economics at the proposed price (D-v2-2)

Owner decisions: D-v2-1 accepted (the `modelled` tier); D-v2-2 delegated, decided as "customer view": the proposal states economics at the price the customer pays.

| Change | Owner | Test |
|---|---|---|
| `financeAtPrice(result, priced_lines)` in `finance.js`: pure, mirrors `runFinance`; reprices year-0 capex, the ITC basis by technology and the MACRS basis (price − 0.5 × ITC [S30 M]); savings, O&M, fuel, replacements and salvage unchanged. Contingency is allocated pro rata. Result shape unchanged, golden hashes unchanged | economics-finance-analyst | `src/engine/financeAtPrice.test.js` (8): equals `runFinance` at cost prices for all 4 samples (1e-6), Tampa hand check, monotonic, ITC rate 0 stays 0, contingency pro rata |
| Proposal economics table: NPV, IRR, paybacks and ITC at the proposed price; NPV at the engine cost basis as a reference row; labelled fallback to the cost basis | proposal-export-engineer | `Proposal.test.jsx` REG v2.1 ×2 |
| Copy: headline claims "at the proposed price (what the customer pays)"; cost-basis NPV as one reference claim; new cost-basis note (tax basis = price paid; confirm with a tax adviser) | proposal-copywriter | `copy.test.js` REG v2.1 ×2 |
| Dashboard and charts: every NPV, IRR and payback labelled "at engine cost basis" | charts-dashboard-engineer | `Dashboard.test.jsx` REG v2.1 |
| End to end on the real Tampa sample, no mocks | main session | `tests/acceptance/v2.1-npv-at-price.test.mjs` (3) |

**Tampa, default pricing (15 % markup, no contingency):** price $1,701,400. NPV −$1,243,264 at the proposed price vs −$1,021,339 at the engine cost basis; the gap is exactly the $221,925 markup, because the owner is tax-exempt and the ITC rate is 0 (FEOC not attested). IRR −3.3 % vs −2.5 %. Payback never within the 25-year horizon on either basis.

**Review (lean round, to save usage):** no separate red-team pass. The economics analyst hand-checked Tampa and rebuilt the cash flows independently; the main session's end-to-end test pins the rendered figures. Gate: `npm run check` 54 files, 1,228 passed, 2 todo; build, secret scan and headers OK; `validate.py` PASS.

**Open (not tax advice):** the ITC basis at the marked-up price, which lines qualify (controls are excluded, as in the engine) and the contingency allocation need a qualified tax adviser. The Incentives section text and the discounted payback in the copy still use the engine basis or are not shown; every figure is labelled with its basis.

## v3 (2026-12-03)

Lean round to save usage: five builders in parallel, QA done by the main session with commands (no separate QA, red-team or orchestrator agents).

| Item | Owner | What changed | Test |
|---|---|---|---|
| Spinning reserve (V2-15, D-07) | dispatch-optimization-engineer (owned outage.js, schema.js and defaults.js for this item) | Optional `assumptions.genset.spinning_reserve_fraction`, default 0.10 (user, **V: unsourced**), bounds [0, 0.5], 0 disables. One shared rule `holdSpinningReserve` in outage.js used by both `simulateOutages` and `dispatch.islandedStep`; an islanded hour without reserve counts as unserved for survival; a genset started only for reserve runs at minimum load and its output is dumped (conservative). `labels.spinning_reserve_fraction` added | `src/engine/spinning-reserve.test.js` (23): r = 0 reproduces the earlier numbers bit for bit; survival never rises with r; dispatch and outage agree; hand-calculated hours |
| Ask-page privacy warning (security F-1) | frontend-engineer | Shown before input: questions go to our server and to Anthropic; do not enter site data or personal information; study data is not sent | `fixround.test.jsx`, `copy.test.js`, `wave5-ui` AC3 |
| NFPA 110 Class field (red-team F-9) | frontend-engineer | Optional Study selector (0.083, 0.25, 2, 6, 48 h, Other); blank = not checked | `studyModel.test.js` REG v3 ×2 |
| Browser smoke test in CI | devops-release-engineer | `npm run test:e2e`; CI job `e2e` installs only Chromium, cached by Playwright version; uploads output only on failure, kept 3 days; `playwright` 1.63.0 pinned as a devDependency; test output gitignored | 40/40 locally |
| Incentives and discounted payback at the price | proposal-copywriter | Total ITC at the proposed price with a tax-basis caveat; per-technology amounts labelled at engine cost basis; discounted payback stated with its basis; spinning-reserve sentence | `copy.test.js` REG v3 ×3 |
| Tax basis | tariff-incentive-analyst, economics-finance-analyst | `app/docs/tax-basis-note.md`: price paid (incl. markup and installation) is the basis for the solar and storage part (M); **contingency is excluded from the ITC and MACRS basis until spent** (code changed); controls, isolation and genset stay out of the ITC basis (V). All conclusions M/V; statute text not reachable from this environment | `financeAtPrice.test.js` REG v3 contingency |

**Spinning reserve, before → after (default 10 %):**

| Sample | Survival | N-1 | Worst start / survived h | Outage fuel max (gal) |
|---|---|---|---|---|
| bayview-clinic | 1 → 1 | 0.0329 → 0.0196 | 5035/225 → 6187/204 | 225.7 → 238.5 |
| harbor-school | 0.6152 → 0.6120 | n/a | 136/0 → 136/0 | 0 → 0 |
| riverside-water | 1 → 1 | 0 → 0 | 4843/107 → 4843/106 | 1317.4 → 1339.0 |
| tampa-outpatient-real | 1 → 1 | 0.9112 → 0.9097 | 0/336 → 0/336 | 92.0 → 99.7 |

Every money figure and every grid-connected figure is unchanged on all four samples. Goldens re-pinned by the main session with that reason recorded; superseded pins updated (Tampa N-1 0.9097, shown as 91 %; Bayview N-1 0.019635; wave5 AC2 goal 0.019).

**Gate:** `npm run check` 55 files, 1,257 passed, 2 todo; build, secret scan and headers OK; `npm run test:e2e` 40/40; `validate.py` PASS.

**Human decisions:** accept or replace the unsourced 10 % spinning reserve (a microgrid controls engineer should confirm it in an islanding study); have a qualified tax adviser review `tax-basis-note.md`.

**Left for later:** a UI input for the spinning-reserve fraction; 5-year MACRS applied to genset and controls (overstates the shield for taxable owners); per-technology ITC at the price; a utility-side interconnection line; reserve-only genset output could displace PV instead of being dumped; ADR 0002 still lists `spinning_reserve_fraction` under the design; the e2e CI job has not yet run on GitHub.

## v3.1 (2026-12-03): v3 backlog

Lean round: four builders, QA by the main session with commands.

| Item | Owner | What changed | Test |
|---|---|---|---|
| Reserve-only genset output | dispatch-optimization-engineer | Shared `placeReserveCommit` (outage.js) used by `simulateOutages` and `islandedStep`: min-load output replaces battery discharge, then PV (capped so the hour still holds its reserve), then charges the battery; remainder dumped. Fuel unchanged. r = 0 identical to v3 | `spinning-reserve.test.js` REG v4 (balance property ×3 seeds, hand cases B/D/E, cap case, r = 0 pins) |
| MACRS by class | economics-finance-analyst | 7-yr and 15-yr HY rows (IRS Pub. 946 Table A-1, M); energy property 5-yr [S30 M]; non-energy lines on `assumptions.macrs.non_energy_class_years` (5/7/15, default 7, user, V); 0.5 × ITC basis reduction on the energy class only; `Result.finance.macrs_classes` | `finance.v31.test.js` (12): class 5 + no interconnection reproduces the old cost-basis NPV/IRR/schedule bit for bit on 4 samples |
| ITC by technology at the price | economics-finance-analyst, proposal-copywriter | `financeAtPrice` returns `itc_by_tech`; copy states per-technology ITC at the proposed price, fallback labelled at cost basis | `finance.v31.test.js`, `copy.test.js` REG v3.1 |
| Utility interconnection line | economics-finance-analyst, proposal-copywriter | `assumptions.capex.interconnection_usd` (default 0, user, V), capex line `interconnection`, excluded from ITC basis, non-energy MACRS class; copy notes when it is $0 | `finance.v31.test.js`, `copy.test.js` REG v3.1 |
| Study inputs | frontend-engineer | Spinning reserve %, interconnection USD, MACRS class select | `studyModel.test.js` (3) |
| ADR 0002 | dispatch-optimization-engineer | `spinning_reserve_fraction` path corrected to `assumptions.genset.*` | doc |

**Before → after (default 10 % reserve):** outage fuel max Bayview 238.5 → 225.2 gal, Riverside 1,339.0 → 1,307.2, Tampa 99.7 → 87.9; Bayview worst start 6187/204 h → 5035/226 h; Riverside 4843/106 → 4843/107; survival and N-1 unchanged. Survival is no longer monotone in the reserve fraction (a reserve commit now acts like cycle charging; Riverside r = 0.5: 0.0919 → 0.0945).

**NPV:** default samples are tax-exempt → unchanged. Taxable (21 %) at cost basis: Bayview −369,985 → −371,661; Harbor −356,845 → −358,491; Riverside −441,709 → −443,298; Tampa −532,192 → −533,868 (hand check: 0.21 × $192,975 controls × (0.8316 − 0.7902) ≈ $1,676).

Goldens re-pinned by the main session with these reasons recorded (`tests/golden/hashes.test.mjs`, `spinning-reserve.test.js` PRE_V215).

**Gate:** `npm run check` 56 files, 1,277 passed, 7 skipped, 2 todo; build, secret scan and headers OK; `npm run test:e2e` 40/40; `validate.py` PASS.

**Human decisions:** a tax adviser should confirm the 7-yr default, the interconnection treatment (customer-paid utility-owned upgrades may not be depreciable; 48E qualified interconnection property ≤5 MW AC not modelled) and the price basis; a controls engineer should confirm charging the battery from a reserve-committed genset and the 10 % reserve.

**Left for later:** `index.js` unwraps capex Quantities, so a `quote` source shows as the default source on capex lines (provenance is correct); `isolation_device_usd` has no schema bound; Study render test for the new fields; proposal scope row for the interconnection line; e2e CI job runs on GitHub with this push. New source to add to the bibliography (human): IRS Publication 946, Appendix A, Table A-1.
