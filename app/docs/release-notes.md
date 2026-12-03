# Release notes

Owner: `product-manager`. Written from passing test evidence. Agents never deploy; Netlify deploys when a human pushes to `main`.

## v3.1 (2026-12-03)

- Study page: optional inputs for spinning reserve (%), utility-side interconnection cost (USD) and the MACRS class for genset, controls, isolation and interconnection (5/7/15 yr).
- Engine: a genset started only for spinning reserve now serves load, then charges the battery; only the remainder is dumped (fuel unchanged). Lower worst-case outage fuel on Bayview, Riverside and Tampa; survival unchanged at the default.
- Finance: solar and storage stay on 5-yr MACRS [S30 M]; genset, controls, isolation and interconnection default to 7-yr (user, V). New `interconnection` capex line (default $0, excluded from the ITC basis, V). The proposal states ITC by technology at the proposed price.
- Default samples are tax-exempt, so their NPVs are unchanged; taxable owners see a slightly lower NPV (about $1.6k–1.9k on the samples).
- Gate: `npm run check` 56 files, 1,277 passed, 2 todo; build, secret scan, headers OK; `npm run test:e2e` 40/40; `validate.py` PASS.

## v3 (unreleased): CI

- The Playwright smoke test (40 checks, incl. `page.pdf()` and 360 px) now runs in GitHub Actions as the `e2e` job; run it locally with `npm run test:e2e`. `playwright` 1.63.0 is pinned as a devDependency; Chromium is cached on that version; artifacts upload on failure only (3 days). `npm test` stays browser-free.

## v1.0.0

**Scope:** see `requirements.md`. 58 requirements (51 original plus 7 added in the wave-4 fix round) across engine, economics, site data, dashboard, proposal, cited Q&A, resources, security and build, plus 12 negative requirements. The traceability table (`requirements.md` section 6) maps every REQ and NEG to a test with status. Two GAP rows remain: REQ-DAT-04 (should) and REQ-BLD-03 (README deploy steps, a document check). PARTIAL rows list their gaps in the table.

**Release gate (main at 2adcf6f)**
- `npm test`: 49 test files, 1117 tests pass (2 todo).
- `npm run build`: passes.
- `check:secrets`: OK on 101 files. `check:headers`: OK.
- `npm audit --omit=dev`: 0 vulnerabilities.
- Team validator (`python3 scripts/team/validate.py`): PASS.
- Playwright smoke: 40/40, including the 360 px overflow check and a PDF print check.
- Live calls (Anthropic, PVWatts) were tested only with mocks. Smoke-test them after deploy.

**Decisions applied** (full table in `requirements.md` section 4)
- D1: sizing never drops an existing emergency genset; removal needs PE and AHJ confirmation (REQ-ENG-16, warning `EXISTING_GENSET_REMOVED`).
- D2: one CSV parser in strict gap mode (REQ-DAT-05); uploads with any gap fail with a row-numbered error.
- D3: domestic-content +2 pp at the 6 % base per statute; elective-pay rule for 1 MWac or more is a warning until the IRS FAQ is verified (REQ-ECO-09).
- D4: survival that depends on one genset is disclosed with the N-1 figure (REQ-ENG-17); N-1 is `null` when there is no genset.

**Behaviour to expect**
- Q&A answers are labelled "summary: rely on the quotes"; URLs and unverified [S##] tokens are stripped.
- Proposals list engine warnings and carry a cover stamp for BESS_PACK_PRICE or DEGRADATION_OFF.

**Real public reference data**
- Fourth built-in sample, `tampa-outpatient-real`: load modelled from NREL ComStock 2018, Hillsborough County outpatient [S57] (`docs/artifacts/real/`); tariff is a real Tampa Electric GSD rate, January 2026 [S58, S59].
- The storm surcharge ending August 2026 is excluded from the modelled energy rate; re-check the tariff before relying on it.
- Banner and proposal note now say "a sample or a modelled profile, not metered data from the facility itself" (REQ-DAT-03). It is still a screening estimate, not the facility's own meter data.

**Deploy (human)**
1. Push to `main`; Netlify builds from `netlify.toml`.
2. Env vars: `ANTHROPIC_API_KEY` (secret, Functions scope); optional `NREL_API_KEY`, `ACCESS_CODE`, `ANTHROPIC_MODEL`.
3. Post-deploy: run `curl -sI https://<site>/study` and ask one Q&A smoke question. Also run one live PVWatts request if `NREL_API_KEY` is set.

**Security**
- CSP with no third-party origins and no inline script or style.
- X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy.
- HSTS for 1 year, without includeSubDomains.
- COOP and CORP.
- Cache-Control no-store on `/api/*`.
- Site data stays in the browser; keys exist only in Functions.

**Known limitations**
- Screening estimate, not tax, legal or engineering advice; engineering studies are still required.
- Bundled PV profiles are synthetic.
- Spinning reserve is not modelled (V2-15).
- Genset fail-to-start is not modelled (v2); outage survival is deterministic over one typical-meteorological-year.
- Demand savings are an upper bound (perfect foresight within the month).
- ITC rules follow docs/07 as of 2026-12-01; re-verify before relying on them. Storage ITC for construction beginning 2034 or later returns 0 with a warning until the phase-down schedule is sourced (OI-1).
- V-status sources are unverified.
- Rate-limit plan availability is unverified.

**Open human decisions** (`requirements.md` section 4, H-1 to H-6): tax adviser on D3; the docs/07 "+10 pp" imprecision (D-09); Bayview economics messaging (D-04); contingency cap 30 % and markup 15 %; HSTS includeSubDomains; removing `blob:` from worker-src.

**Open QA items (low):** D-11 test timeouts in `vitest.config.js` (frontend-engineer / architect); unused `parseLoadCsv` in `src/engine/load.js` (load-resilience-analyst).

## v2.0.0: What changed from v1 to v2

Source: `v1-feedback.md` (15 items, owner review of the live Tampa real-data sample). Requirements: `requirements.md` section 9 (REQ-V2-01 to REQ-V2-15). Written from the working diff; test counts for v2 are not recorded here until QA and the release gate run `npm test` and `npm run build`.

1. Solar deadline: Incentives paragraph and solar caveat now give the same binding December 31, 2027 statement (REQ-V2-01).
2. Codes list: matches the engine (generator never removed, NFPA 110 Class check, outdoor and indoor fire-protection cost line) (REQ-V2-02).
3. Assumptions: indoor 0.05 and outdoor 0.03 fire fractions both listed; outdoor is optional, default `user`/V (REQ-V2-03).
4. Costs: "Engine cost basis (used for NPV)" versus proposed price, with a note (REQ-V2-04).
5. Outage cap: "at least 336 hours (the longest outage simulated)" at the cap (REQ-V2-05).
6. N-1 survival: shown whenever a generator exists; supersedes REQ-ENG-17 AC2 (REQ-V2-06).
7. Screening message: once on the cover and once in Assumptions (REQ-V2-07).
8. Resilience caveat: once per section (REQ-V2-08).
9. Data tier: shown once; per-claim "[synthetic]" tag removed; Tampa sample is "modelled (public NREL data)" (REQ-V2-09).
10. Engineering studies: full six-item list once instead of a bare sentence (REQ-V2-10).
11. "Prepared for": "Not specified" unless a client is entered (REQ-V2-11).
12. Assumptions table: full precision (0.000035) and H/M/V status for every cited source (REQ-V2-12).
13. CSV upload: new `modelled` load tier (screening); supersedes the L1/L2/synthetic set in REQ-ENG-04 (REQ-V2-13).
14. Emissions: location-based, avoided (non-baseload) and on-site change rows (REQ-V2-14).
15. Resources: privacy paragraph appears once (REQ-V2-15).

**Known limits / still open**
- Spinning reserve is not modelled (V2-15 backlog, unchanged).
- Live Q&A (Anthropic) and live PVWatts were not exercised in the v1 review or this round; smoke-test after deploy.
- V-status items still open: the user/V defaults, including both BESS fire fractions (0.05 indoor, 0.03 outdoor; S08 supports the requirement, not the number), and the critical-load split for the Tampa sample (user/V). S51 (NFPA 110 edition) is M and not confirmed; S57 and S58 are H per docs/sources.md, but the storm-surcharge exclusion in the Tampa tariff needs re-checking. Confirm with a vendor, fire-protection engineer or tax adviser.
- A `modelled` tier is a screening estimate: obtain utility interval data before relying on peak, savings or resilience figures.
- Genset fail-to-start is still not modelled; N-1 is a single-failure check only.
- Incentive, code and safety text is not legal, tax or engineering sign-off (tax adviser, PE, AHJ).
- Tests for the back-compat path of the optional outdoor fire fraction were not identified in the diff (possible GAP, QA).

## v3.0.0

- Spinning reserve: 10 % of load (user assumption, unverified) is held in islanded hours; survival figures are slightly lower where it binds (Tampa N-1 91.1 % → 91 %, Bayview 3.3 % → 2.0 %). Money figures unchanged.
- Ask page warns, before you type, that questions go to Anthropic and not to enter personal data.
- Optional NFPA 110 Class field on the Study form switches on the fuel-tank check.
- The proposal's total tax credit and discounted payback are stated at the proposed price; contingency is no longer counted in the tax-credit or depreciation basis.
- The browser smoke test runs in CI.

## v2.1.0: economics at the proposed price

- The proposal's headline net present value, IRR, payback and tax credit are now calculated at the proposed price the customer pays (cost basis plus contingency and markup). The engine cost-basis NPV is shown once for reference. Owner decision D-v2-2.
- The Results dashboard labels its NPV, IRR and payback "at engine cost basis".
- Tampa sample at default pricing: NPV −$1,243,264 at the price vs −$1,021,339 at cost basis.
- The `modelled` load tier is confirmed by the owner (D-v2-1).
- Netlify skips builds for pushes that change no deployed files.

## v2 (backlog)
See section 5 of `requirements.md`.
