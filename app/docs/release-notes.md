# Release notes

Owner: `product-manager`. Written from passing test evidence. Agents never deploy; Netlify deploys when a human pushes to `main`.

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

## v2 (backlog)
See section 5 of `requirements.md`.
