# Microgrid Feasibility Studio (app)

A web app that sizes, simulates and prices solar + battery + generator microgrids for commercial and critical-facility sites. It produces a cited, printable feasibility proposal. The engine is deterministic: no LLM output ever enters a calculation or a proposal number. The only LLM feature is a cited Q&A over the project documents, and it shows verbatim quotes.

**This is a screening tool. It is not tax, legal or engineering advice.** Incentive, code and safety statements need review by a tax adviser, a licensed professional engineer and the authority having jurisdiction.

## Documents

- Architecture decisions: [ADR index](docs/adr/README.md) ([0001 stack](docs/adr/0001-stack.md), [0002 contracts](docs/adr/0002-contracts.md), [0003 Netlify and keys](docs/adr/0003-netlify-and-keys.md), [0004 fix-round contract changes](docs/adr/0004-fix-round-contract-changes.md))
- [Requirements](docs/requirements.md) (open human decisions H-1..H-6 are in section 4)
- [Test plan](docs/test-plan.md)
- [Security and privacy](docs/security.md)
- [Codes checklist](docs/codes-checklist.md)
- [Release notes](docs/release-notes.md)

## Prerequisites

Node.js 22 or newer and npm. No API keys are needed to develop, test or build.

## Local development

```bash
cd app
npm ci
npm run dev        # Vite dev server on http://localhost:5173
```

The Q&A page and live PVWatts need the serverless functions. To run them locally, install the Netlify CLI on your own machine and, from `app/`, run `npx netlify-cli dev` (port 8888, proxies Vite). Put keys in an untracked `app/.env` (git-ignored). Without keys the functions answer `503 NOT_CONFIGURED` and the app falls back to bundled data.

## Tests and build

```bash
cd app
npm test           # Vitest: engine, golden, property, security, static config
npm run build      # builds the docs index, then dist/
npm run check      # npm test + build + check:secrets + check:headers
npm run test:e2e   # Playwright smoke (40 checks, Chromium); not part of npm test
```

`npm run check` is the release gate. `check:secrets` scans `dist/`, `src/` and `netlify/functions` for key names, `sk-ant` keys, key-shaped strings and the server-index sentinel. `check:headers` parses `../netlify.toml` and asserts the REQ-SEC-02 headers. CI (`.github/workflows/ci.yml`) runs the same steps on push and pull request to `main`, plus a separate `e2e` job that runs `npm run test:e2e` (Chromium only, browser download cached on the Playwright version, output uploaded only on failure with 3-day retention).

`npm run test:e2e` builds `dist/`, starts `vite preview` on port 4179 and drives it with the pinned `playwright` devDependency. First run: `npx playwright install --with-deps chromium`. It needs `pdftotext` (poppler-utils) for the print check. `E2E_SKIP_BUILD=1` reuses an existing `dist/`. Output goes to `test-results/` (git-ignored).

## Deploy to Netlify (human step)

Agents never deploy. Netlify builds when a human pushes to `main`.

1. In Netlify choose **Add new project**, then **Import from GitHub**, and pick `powermath801722/MicrogridTeam`.
2. Leave the build settings alone. They come from `netlify.toml` (base `app`, command `npm run build`, publish `dist`, functions `netlify/functions`, Node 22).
3. Under **Site configuration, Environment variables** add:

| Variable | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | for Q&A | Tick "Contains secret values". Scope: **Functions** only |
| `NREL_API_KEY` | optional | Enables opt-in live PVWatts. Secret, Functions scope |
| `ACCESS_CODE` | optional | If set, `/api/ask` and `/api/pvwatts` require it. Secret, Functions scope |
| `ANTHROPIC_MODEL` | optional | Overrides the default model id |

4. Click **Deploy**.

### Post-deploy check

```bash
curl -sI https://<site>/study
```

Confirm `content-security-policy`, `x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy`, `permissions-policy`, `strict-transport-security` and `cross-origin-opener-policy` are present (this proves they apply to the SPA rewrite). Then open `/ask` and submit a smoke question such as "What battery round-trip efficiency does the model assume?". Expect an answer with verbatim quotes, or a refusal if it is not in the documents. Confirm the rate limit plan setting in the Netlify UI.

## Resources page

`/resources` lists the project bibliography with source status (H high, M medium, V unverified) and the course guide link. It is public by design. The Q&A document index is not: it is bundled into `ask.mjs` only.

## Security notes

- Keys are read only inside Netlify Functions handlers. Nothing secret or server-only ships in `dist/` (checked by `check:secrets` and `tests/security.test.mjs`).
- Uploaded load data, tariffs and branding stay in the browser. Only the Q&A question text and, after consent, PVWatts location fields leave it.
- Do not paste site data or personal information into Q&A: questions go to Anthropic.
- CSP has no third-party origins and no inline scripts or styles. See [security.md](docs/security.md) for the threat model and findings.

## Known limitations

- PV profiles bundled for offline use are synthetic. Live PVWatts is opt-in and needs `NREL_API_KEY`.
- Items with status V (unverified) in `docs/sources.md` are not relied on without human confirmation. ITC, FEOC and elective-pay rules follow docs/07 as of 2026-12-01 and must be re-verified before relying on them.
- Spinning reserve is not modelled in islanded hours; genset fail-to-start/fail-to-run and the N-1 figure are deterministic only (Monte Carlo is v2). Other v2 items are in requirements.md section 5.
- Demand-charge savings are an upper bound (perfect foresight within the month).
- Open human decisions H-1..H-6 (tax treatment, docs/07 wording, Bayview messaging, contingency and markup, HSTS includeSubDomains, `blob:` in worker-src) are in [requirements.md section 4](docs/requirements.md).
- `config.rateLimit` behaviour and plan availability are unverified (V) until checked in the Netlify UI.
