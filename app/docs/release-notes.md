# Release notes

Owner: `product-manager`. Release notes are written from passing test evidence and the red-team review; nothing here is a claim until `npm test` and `npm run build` pass. Agents never deploy; Netlify deploys when a human pushes to `main`.

## v1.0.0 (unreleased, scope defined 2026-12-01)

**Scope:** see `requirements.md`. 58 requirements (51 original plus 7 added in the wave-4 fix round) across engine, economics, site data, dashboard, proposal, cited Q&A, resources, security and build, plus 12 negative requirements.

**Status by requirement:** not yet built. QA fills the test column in the trace table, and this section is completed at release.

**Known limitations to state at release**
- Screening estimate; engineering studies are still required. Not tax, legal or engineering advice.
- Deterministic outage survival over one typical-meteorological-year; genset fail-to-start/fail-to-run is not modelled (v2).
- Demand savings are an upper bound (perfect foresight within the month).
- ITC rules follow docs/07 as of 2026-12-01; re-verify before relying on them.
- Storage ITC for construction beginning 2034 or later returns 0 with a warning until the phase-down schedule is sourced (OI-1).

**Needs for release:** red-team numbers audit passes; security header and secret-scan tests pass; README deploy steps verified by a human.

## v1 review and fix round (DRAFT; devops finalises in wave 5)

Trigger: wave-4 review by QA, security, codes and both red-team agents (main at 06975d3: 943 tests pass, 7 fail). Nothing below is a claim of "fixed" until `npm test` and `npm run build` pass; devops completes this section in wave 5.

**Decisions applied** (full table in `requirements.md` section 4)
- D1: sizing never drops an existing emergency genset; removal needs PE and AHJ confirmation (REQ-ENG-16).
- D2: one CSV parser in strict gap mode wired into the upload worker (REQ-DAT-05).
- D3: domestic-content +2 pp at the 6 % base stays per statute; elective-pay rule for 1 MWac or more is a warning until the IRS FAQ is verified (REQ-ECO-09).
- D4: survival that depends on one genset is disclosed with the N-1 figure (REQ-ENG-17).

**Requirements added or changed:** REQ-ENG-16, REQ-ENG-17, REQ-ECO-09, REQ-DAT-05, REQ-PRO-06 (engine warnings in the proposal), REQ-ASK-06 (answer-text verification), REQ-SEC-06 (Q&A privacy notice). REQ-BLD-02 now says Vitest. Spinning reserve (D-07) moved from REQ-ENG-07 to v2 (V2-15). The traceability table now carries the test map from `test-plan.md` section 3.

**Behaviour changes to expect**
- Golden hash pins (`tests/golden/hashes.test.mjs`) change from intentional fixes; QA re-pins after the round and reports the diff.
- Uploads with any gap now fail with a row-numbered error (strict mode).
- Q&A answers are labelled "summary: rely on the quotes"; URLs and unverified [S##] tokens are stripped.
- Proposals list engine warnings and carry a cover stamp for BESS_PACK_PRICE or DEGRADATION_OFF.

**Open for devops (wave 5):** DEFECT-QA-01 (engine imports in plain Node 22), DEFECT-QA-02 ([[headers]] in `netlify.toml`), `check:secrets` and `check:headers` scripts, README deploy-step check, final test counts.

**Open human decisions** (listed in `requirements.md` section 4, H-1 to H-6): tax adviser on D3; the docs/07 "+10 pp" imprecision; Bayview economics messaging; contingency cap 30 % and markup 15 %; HSTS includeSubDomains; removing `blob:` from worker-src.

**Known limitations added:** spinning reserve is not modelled in islanded hours; the genset N-1 figure does not model fail-to-start (v2 Monte Carlo).

## v2 (backlog)
See section 5 of `requirements.md`.
