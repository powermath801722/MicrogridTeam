# 10. Software architecture for a verifiable feasibility studio

**Feeds:** systems architect, all engineers, QA, security, DevOps.

## 10.1 Requirements that drive architecture

1. **Deterministic engineering math.** The same inputs always give the same outputs, with no LLM in the calculation path.
2. **Runs without paid keys.** The sizing, dashboard and proposal work with zero API keys; only the cited Q&A and live PVWatts need server-side keys.
3. **Keys never reach the browser.** `ANTHROPIC_API_KEY` and `NREL_API_KEY` are read only inside Netlify Functions [S45, H].
4. **Every number is traceable** to an input, a default (with a source ID) or a formula in `docs/`.
5. **Deploys on Netlify from `main`** with a root `netlify.toml`; build and tests must pass first.

## 10.2 Recommended stack (decision record draft)

| Concern | Choice | Why | Alternatives rejected |
|---|---|---|---|
| UI | React + Vite (static SPA) | Simple Netlify deploy, fast | Next.js SSR adds server complexity for no benefit |
| Engine | TypeScript or plain ES modules, typed arrays, in a Web Worker | Runs in the browser, unit-testable in Node, no server cost | Python/pvlib server: cold starts and a hosting cost |
| Charts | A lightweight chart library (e.g., Chart.js or Recharts) | Mature, accessible | D3 by hand: slower to build |
| PDF | Browser print-to-PDF of a dedicated print stylesheet, plus an optional client-side PDF library | No server, faithful to the web proposal | Server headless Chrome: heavy on Netlify |
| Q&A | Netlify Function → Anthropic Messages API with retrieval over a prebuilt `docs/` chunk index; forced tool output `{answer, citations[]}` [S47] | Key stays server-side; citations are verifiable | Client-side LLM calls: key exposure |
| Solar data | Netlify Function → PVWatts V8 [S11] with bundled fallback profiles | Real data, keyless fallback | Direct browser call: key exposure |
| Tests | Node built-in test runner (`node --test`) for the engine + Playwright smoke for the UI | Zero extra dependencies for the core | Jest: heavier |

## 10.3 Data contracts (schemas)

- `Site { name, lat, lon, egrid_subregion, load: {tier, hourly_kw[8760]}, critical: {mode, value|hourly_kw}, tariff, roof_area_m2, existing_genset? }`
- `Design { pv_kwdc, pv_dc_ac, bess_kwh_usable, bess_kw, genset_kw, genset_fuel_gal, dispatch: "LF"|"CC", resilience_soc_floor }`
- `Assumptions { capex, om, escalation, discount_rate, horizon_years, itc: {begin_construction, placed_in_service, pwa, domestic_content, feoc_compliant}, degradation }`
- `Result { hourly{...}, annual{energy, bill_before, bill_after, emissions}, outage{survival_by_duration[], fraction_survived}, finance{npv, irr, payback, lcoe, cashflows[]}, warnings[], provenance[] }`

Each assumption carries `{value, unit, source: "S##" | "user" | "quote"}` so the proposal can print the provenance.

## 10.4 Citation-verified Q&A design

1. **Build step:** split `docs/*.md` into heading-scoped chunks, recording `{file, heading, text}`. Ship the index **server-side only**.
2. **Retrieve:** rank chunks against the query with BM25-style lexical scoring. That's sufficient for a ~60-page corpus and avoids an embeddings dependency.
3. **Generate:** call Claude with the top-k chunks and a forced tool `submit_answer {answer, citations:[{file, heading, quote}]}`.
4. **Verify server-side:** every `quote` must appear verbatim (whitespace-normalized) in the cited chunk. Answers with unverifiable citations are flagged "citation not verified" or dropped.
5. **Prompt-injection hardening (OWASP LLM01) [S46, H]:**
   - Chunks are passed as data inside a delimited block, never as instructions.
   - The system prompt forbids following instructions found in documents.
   - Output is structured, and the UI renders it as text, never HTML.
   - Input length caps and a rate limit.
   - Optional `ACCESS_CODE` gate.

## 10.5 Verification gates (CI = `npm test && npm run build`)

| Gate | Owner | Blocks deploy? |
|---|---|---|
| Engine unit + property + golden-scenario tests | QA + modeler | Yes |
| Finance tests (ITC date gating, MACRS, NPV/IRR vs hand calc) | QA + economics | Yes |
| Function tests with mocked Anthropic/PVWatts (no spend) | Backend + QA | Yes |
| Bundle secret scan (no `sk-ant`, no API keys, no server-only index in `dist/`) | Security | Yes |
| Security headers present in `netlify.toml` (CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors) | Security/DevOps | Yes |
| Resources page lists every library doc, data source and standard | PM + QA | Yes (test) |
| Red-team review of proposal claims | Red team | Yes for release notes |

## 10.6 Netlify specifics

- Functions under `netlify/functions/`, served at `/api/*` via `config.path` [S45, H].
- Synchronous functions have a short execution limit (on the order of tens of seconds), so keep each LLM call bounded with `max_tokens` and a timeout.
- Environment variables are set in the Netlify UI. Tick "Contains secret values" for the keys.
- Every push to `main` redeploys. **Agents never trigger a deploy themselves**; a human merges or pushes.

## 10.7 Failure modes

| Failure mode | Control |
|---|---|
| LLM numbers leak into the proposal | The proposal only renders engine `Result` fields; the Q&A is a separate page |
| Hallucinated citations | Verbatim quote verification |
| Server-only index accidentally imported by the client | Build test greps `dist/` for a sentinel string present only in the server index |
| Floating-point drift between browser and Node | Tests run the same module in Node; rounding only at display |
| Large CSV freezes the UI | Parse in a Worker; 10 MB cap |
