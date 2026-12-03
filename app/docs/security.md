# Security and privacy: Microgrid Feasibility Studio v1

- **Owner:** security-privacy-engineer (Viktor, SEC-1). Reviewed 2026-12-02 against `main` at c076b13 plus the wave-3 builds.
- **Requirements:** REQ-SEC-01 to REQ-SEC-05, REQ-DAT-02, REQ-ASK-04, REQ-NEG-12 (`app/docs/requirements.md`).
- **Sources:** docs/10 §10.1–10.7; ADR 0003; [S45 H] Netlify Functions, env vars and `netlify.toml`; [S46 H] OWASP Top 10 for LLM Applications (2025). Additional Netlify pages used to check rate limits and header scope are listed under "New sources" in the SEC-1 report. They are not yet in `docs/sources.md`.
- **Tests:** `app/tests/security.test.mjs` runs as part of `npm test`.
- This is an engineering security review. It is not a penetration test, a legal privacy opinion or a compliance certification. Before any deployment that handles real customer data, a qualified application-security reviewer and the data owner's privacy counsel should review it.

## 1. Threat model (data flow)

Assume `dist/` is public. Anyone can read every byte of it.

| Flow | Data | Leaves the browser? | Control |
|---|---|---|---|
| Static assets | JS, CSS, HTML | n/a (download only) | CSP `script-src 'self'`, no inline script, no third-party origins |
| Load CSV upload | Site interval data (may be commercially sensitive) | **No** | `FileReader` → Web Worker parse. No storage API, no network call (static test and Playwright request log) |
| Study form, tariff, results, proposal, branding logo | Site details, costs, logo | **No** | Kept in React memory only. No `localStorage`, `sessionStorage` or IndexedDB. Logo becomes a `data:` URL in memory. Print-to-PDF is local |
| `/api/ask` | The question text only | Yes, to our function, then to `api.anthropic.com` | 4 KB body cap, 500-char question, rate limit, optional access code, nonce-delimited prompt, verbatim-quote verification |
| `/api/pvwatts` (opt-in, consent text shown) | lat, lon, tilt, azimuth, losses, DC/AC ratio, inverter efficiency | Yes, to our function, then to `developer.nlr.gov` | 2 KB body cap, every number bounded, fixed upstream URL, key in a header |
| Secrets | `ANTHROPIC_API_KEY`, `NREL_API_KEY`, `ACCESS_CODE` | Never | Read only inside function handlers [S45 H]. Never logged or echoed. `envPrefix: 'MGFS_PUBLIC_'`, `sourcemap: false` |
| Server docs index | Chunked `docs/*.md` + sentinel `MGFS_SERVER_INDEX_SENTINEL_7f3a` | Never in `dist/` | Bundled into `ask.mjs` by esbuild. Static no-import test. `dist/` sentinel and chunk-text scan |

Threats and the test that covers each (all in `tests/security.test.mjs` unless stated otherwise):

| # | Threat | Test |
|---|---|---|
| T1 | A key, or a key-shaped string, is inlined into `dist/` | `bundle secret scan` (patterns + entropy), scanner self-test with injected fakes |
| T2 | The server docs index is bundled into `dist/` | Sentinel scan, plus 60-char windows of every non-bibliography chunk searched in `dist/` |
| T3 | Client code imports `server-data/` or `netlify/functions/` | Static import graph check over `src/**` |
| T4 | Client reads secret env through `import.meta.env` / `process.env` | Static check, plus `vite.config.js` `envPrefix` and `sourcemap` assertions |
| T5 | Site data is persisted or sent anywhere | Static check: no storage, beacon, XHR or WebSocket APIs. Every `fetch` call site targets `/api/ask` or `/api/pvwatts`. Playwright run (§3.3) |
| T6 | A function echoes a key or upstream error text | Mocked-fetch matrix over both functions: the key never appears in any response body or header, nor in console output |
| T7 | Oversized or malformed input reaches upstream | Body and field caps on both functions, no outbound fetch on rejection |
| T8 | A hostile CSV (huge, too many rows, formulas, NaN, out of range) | Ingest bound tests. Formula cells are neutralised in echoed messages |
| T9 | XSS through text fields, model output or logo | No `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`new Function` in `src/` (static). Logo is a raster `data:` URL only (SVG rejected by `branding.js`). CSP |
| T10 | Clickjacking, MIME sniffing, referrer leakage, cross-window attacks | Header block (§3), checked in the doc and, once merged, in `netlify.toml` |
| T11 | Prompt injection in docs chunks or questions [S46 H] | `tests/ask.test.mjs` (owner: backend): nonce delimiters, forced tool, verbatim verification. The proposal never renders LLM output (team rule 1) |

## 2. Key isolation rules (binding for every function author)

These restate ADR 0003 §2 and add the review results.

1. Read `ANTHROPIC_API_KEY`, `NREL_API_KEY` and `ACCESS_CODE` only inside the default export, then pass them to `handle(req, { env })`. Never read them at module top level.
2. Never log a key, a request body or an upstream body. Neither function calls `console.*`, and the tests spy on console to keep it that way.
3. Error responses are fixed strings: `{ error: { code, message } }`. They carry no stack, no upstream body and no env value.
4. A missing key returns `503 NOT_CONFIGURED` with no outbound fetch.
5. Send keys in request **headers** (`x-api-key`, `X-Api-Key`), never in the URL. URLs end up in upstream access logs.
6. No secret may use the `MGFS_PUBLIC_` prefix, and v1 needs no client env vars at all. The `VITE_` prefix is not exposed (ADR 0001).
7. In the Netlify UI, tick "Contains secret values" for the keys and scope them to **Functions** only [S45 H].
8. `.env` and `.env.*` are git-ignored (`app/.gitignore`); the test asserts this.

## 3. Security headers (REQ-SEC-02)

### 3.1 The block (devops-release-engineer merges this into the root `netlify.toml` in wave 5)

`tests/security.test.mjs` parses this exact fenced block and checks it. Once `netlify.toml` has `[[headers]]`, the test applies the same checks to that file too.

```toml
# Security headers (REQ-SEC-02). Proposed by security-privacy-engineer (app/docs/security.md §3).
# Netlify applies [[headers]] only to responses served from its CDN (static files and the SPA
# rewrite). They never apply to Netlify Function responses, so ask.mjs and pvwatts.mjs set
# Cache-Control and their other headers in code [S45 H].
[[headers]]
  for = "/*"
  [headers.values]
    Content-Security-Policy = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    X-Frame-Options = "DENY"
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"
    Permissions-Policy = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), browsing-topics=()"
    Strict-Transport-Security = "max-age=31536000"
    Cross-Origin-Opener-Policy = "same-origin"
    Cross-Origin-Resource-Policy = "same-origin"
    X-Permitted-Cross-Domain-Policies = "none"

[[headers]]
  for = "/api/*"
  [headers.values]
    Cache-Control = "no-store"
```

### 3.2 Directive rationale and deviations from the REQ-SEC-02 text

| Directive | Why |
|---|---|
| `script-src 'self'` | Vite emits one external module entry. `dist/index.html` has no inline script, and the modulepreload polyfill is bundled. No `'unsafe-eval'`: nothing in `src/` evaluates strings |
| `style-src 'self'`, **no `'unsafe-inline'`** | React applies the `style` props (Proposal CSS variables, chart legend swatches, Dashboard margins) through the CSSOM (`element.style.setProperty`). CSP does not govern the CSSOM, so no inline-style allowance is needed. Verified in Chromium with zero violations (§3.3). If a future change adds a `<style>` element or a parsed `style="..."` attribute in HTML, the test run will show a violation. Fix the markup; do not loosen the CSP |
| `img-src 'self' data:` | Branding logos are raster `data:image/(png|jpeg|gif|webp);base64` URLs held in memory (`branding.js` rejects SVG). Charts are inline SVG elements, not images |
| `worker-src 'self'`, **no `blob:`** | The engine worker is a same-origin module worker (`new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })` → `/assets/worker-*.js`). REQ-SEC-02 allowed `blob:`. It is not needed, so it is left out (tighter). Add it only if a blob worker is introduced |
| `connect-src 'self'` | The browser only talks to its own origin (`/api/ask`, `/api/pvwatts`). Upstream hosts are reached only server-side (REQ-SEC-04). Verified: a `fetch('https://example.com')` from the page is blocked |
| `frame-ancestors 'none'` + `X-Frame-Options: DENY` | Clickjacking. XFO covers old browsers |
| `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` | Standard hardening. Forms submit through JS handlers (`preventDefault`) |
| `frame-src 'none'`, `media-src 'none'` | The app embeds no frames or media. External links open in new tabs with `rel="noopener noreferrer"` |
| `Strict-Transport-Security: max-age=31536000` | One year. `includeSubDomains` and `preload` are left to the custom-domain owner, because they affect sibling subdomains and preload is hard to undo |
| `Cross-Origin-Opener-Policy: same-origin` | Isolates the browsing context from cross-origin openers or popups. External links use `noopener` anyway |
| `Cross-Origin-Resource-Policy: same-origin` | Stops other origins embedding our assets. Nothing legitimate needs to |
| `Permissions-Policy` | Denies powerful features the app never uses. `bluetooth` was removed because Chromium 1243 logs "Unrecognized feature". `interest-cohort` is deprecated and was left out for the same reason |
| `/api/*` `Cache-Control: no-store` | Kept because REQ-SEC-02 lists it. Netlify does **not** apply `[[headers]]` to function responses, so the real control is in the functions: both already send `Cache-Control: no-store` |

`upgrade-insecure-requests` is omitted. All resources are relative and same-origin, and HSTS already forces HTTPS.

### 3.3 Browser verification (2026-12-02)

- **Method:**
  1. Ran `npm run build`.
  2. Served `dist/` from a scratch Node static server with SPA fallback that sent exactly the §3.1 `/*` headers. `/api/*` was stubbed with a 503.
  3. Drove it with Playwright 1.63 (global install, Chromium 1243, `createRequire`).
  4. Recorded `securitypolicyviolation` events, console errors and warnings, page errors and every request.
- **Flows covered:**
  - `/` → "Run study for" the first sample (module worker starts) → `/results` (18 SVG charts) → `/proposal` via client navigation;
  - logo upload (PNG becomes a `data:` URL `<img>`);
  - print media plus `page.pdf()`;
  - `/study` deep link: selected "Upload my own hourly CSV", uploaded `docs/artifacts/sample-site-load-8760.csv` (8,760 rows parsed in the worker), ran the study → `/results`;
  - deep links to `/results`, `/proposal`, `/resources`, `/ask` (submitted a question, got the expected 503 alert) and `/no-such-page`.
- **Result:**
  - **0 CSP violations** in all app flows. **0 page errors.**
  - The only console error from the app flows is the expected 503 from the stubbed `/api/ask`.
  - **0 third-party requests**, and **0 request bodies containing load data**. The only API call was `POST /api/ask` with `{"question": ...}`.
- **Negative controls** confirm the CSP was enforced: an injected inline `<script>` was blocked (`script-src-elem`), and `fetch('https://example.com/x')` was blocked (`connect-src`).
- **Not covered:**
  - the live-PVWatts opt-in path (same-origin `/api/pvwatts`, so `connect-src 'self'` covers it);
  - Firefox and WebKit;
  - real Netlify CDN behaviour.

  After the first deploy, a human should run `curl -sI https://<site>/study` to confirm that the headers are present on the SPA rewrite.

## 4. Function review (`ask.mjs`, `pvwatts.mjs`)

| Area | `ask.mjs` (backend-citation-engineer) | `pvwatts.mjs` (pv-resource-modeler) |
|---|---|---|
| Method / media type | POST only (405 + `Allow`), JSON only (415) | Same |
| Body cap | 4,096 B. Checks `Content-Length` first, then counts bytes while streaming and cancels the stream over the cap | 2,048 B, but checked only **after** `req.text()` has read the whole body (finding F-3) |
| Field bounds | Question 1–500 chars after control-char strip | All 9 numbers finite and bounded, integers where required |
| Key handling | Header `x-api-key`. Missing key → 503, no fetch | Header `X-Api-Key`. Missing key → 503, no fetch |
| Error leakage | Fixed messages. Upstream body never forwarded. Catch-all → 500 `INTERNAL` | Fixed messages, but the upstream HTTP status appears in the message (`HTTP 403`), which tells a caller the key is rejected (F-5, low) |
| SSRF | Fixed upstream URL. Model id from env checked against `^[A-Za-z0-9._:-]{3,80}$` | Fixed upstream URL. Query built with `URLSearchParams` from validated numbers only |
| CORS | No `Access-Control-*` headers. A cross-origin JSON POST needs a preflight, OPTIONS → 405, so browsers block cross-site use. Non-browser clients are limited by rate limit and access code | Same |
| Rate limit | `config.rateLimit` 20 per 60 s per IP+domain, plus an in-instance 20/min limiter | `config.rateLimit` 10 per 60 s per IP+domain, no local limiter |
| Access code | Optional. SHA-256 + `timingSafeEqual` | Optional. Plain `!==` comparison (F-2, low) |
| Timeout | 20 s `AbortController` | 10 s `AbortController` |
| Response headers | `Content-Type`, `Cache-Control: no-store` | Same. Neither sets `X-Content-Type-Options: nosniff` (F-4, low; the CDN headers do not apply to functions) |
| Prompt injection [S46 H] | Nonce delimiters, system prompt treats data as data, forced tool, verbatim-quote verification against retrieved chunks, answer rendered as text | n/a |

**`config.rateLimit` semantics.** docs.netlify.com was not reachable from the review sandbox. These points come from Netlify search-result excerpts and a Netlify guide, so treat them as V until a human re-checks the docs page:

- Function rate limits are declared in the function's exported `config` and need a `path` there too. They cannot be set in `netlify.toml`.
- `windowSize` is in seconds. Netlify's guide gives 1–180 s.
- `aggregateBy: ["ip", "domain"]` gives each client IP its own counter per domain. Domain-only pooling is an Enterprise feature.
- When the limit is exceeded the platform returns HTTP 429, or rewrites if `action: "rewrite"` with `to` is set.
- Availability on the site's plan and the exact counting window must be confirmed in the Netlify UI.

Both functions' values (20/60 s and 10/60 s) are inside the documented range.

## 5. Data-handling rules (v1)

1. **Site data stays in the browser.** Load CSVs, tariffs, site details, branding, results and the proposal are never sent to any server, never written to `localStorage`, `sessionStorage`, IndexedDB or cookies, and never logged. "Clear study data" in the footer drops them from memory, and closing the tab does too.
2. **The only network calls** are same-origin static assets, `POST /api/ask` (question text only) and, after explicit consent, `POST /api/pvwatts` (location and system fields only). There is no analytics, tracking, font CDN or third-party script.
3. **Functions are stateless and silent.** No request or response bodies are logged or stored. Netlify's own platform request logs (path, status, IP) are outside the app's control. The privacy note should not claim otherwise.
4. **Q&A questions go to Anthropic.** The Ask page must tell users not to paste site data or personal information (REQ-SEC-04 AC3). That text is **missing today** (F-1).
5. **Uploaded files are data, never code.** CSV cells are parsed as numbers and never evaluated. Echoed cell text is control-stripped, capped at 40 chars and formula-neutralised. Logos must be raster `data:` URLs ≤ 1.4 M chars. SVG is rejected.
6. **LLM output is text.** It is rendered as React text nodes only and never reaches the engine or the proposal (team rule 1).
7. **Anything new that persists data or adds an origin** (accounts, saved studies, analytics, a CDN) needs a new privacy review and ADR before it is built (ADR 0003 §7).

## 6. Input bounds review (REQ-SEC-03, assumption A-2)

Reviewed `BOUNDS` in `src/engine/schema.js` (owner: data-schema-engineer, Sam). Results:

- Every Quantity field in `QUANTITY_FIELDS` has a bound.
- Every `num()` call uses a bounded path.
- Non-finite values and strings are rejected before the range check.
- The test asserts the REQ-SEC-03 figures below.

**Confirmed as proposed by REQ-SEC-03:**

| Field (schema path) | Bound | Status |
|---|---|---|
| `design.pv.kwdc` | 0–5,000 kWdc | confirmed |
| `design.bess.kwh_usable` / `kwh_nameplate` | 0–20,000 kWh | confirmed |
| `design.bess.kw` | 0–10,000 kW | confirmed |
| `design.genset.rated_kw`, `site.existing_genset.rated_kw` | 0–5,000 kW | confirmed |
| `design.genset.tank_gal`, `site.existing_genset.tank_gal` | 0–50,000 gal | confirmed |
| `site.roof_area_m2` | 0–100,000 m² | confirmed |
| `site.location.lat_deg` / `lon_deg` | −90..90 / −180..180 | confirmed |
| `design.pv.inverter_eff`, `design.bess.rte_ac` | 0.5–1 | confirmed |
| `design.bess.soc_min` / `soc_max` / `resilience_soc_floor` | 0–1 | confirmed |
| `assumptions.discount_rate` | 0–0.20 | confirmed |
| `assumptions.horizon_years` | 1–40, integer | confirmed |
| `assumptions.pricing.markup` | 0–0.40 | confirmed |
| `site.resilience_goal.duration_h` | 1–336 h, integer | confirmed |
| CSV size / rows / values | ≤ 10 MiB (10,485,760 B) before parsing; ≤ 35,136 data rows (366 d × 96); 0 ≤ kW ≤ 100,000 | confirmed (row cap is Sam's choice; it allows 15-min leap-year data) |
| Text fields | ≤ 200 chars (`TEXT_MAX_CHARS`) | confirmed |

**Additional bounds Sam chose. Reviewed and accepted as security bounds only.** Their engineering plausibility is for the domain owners.

- `floor_area_m2` 0–1e6.
- `carport_spaces` 0–10,000.
- tariff `fixed_monthly` 0–1e6 USD.
- `rate_kwh` 0–5 USD/kWh.
- demand 0–500 USD/kW.
- `escalation_pct_yr` 0–20, in **percent**. Note the unit difference from `assumptions.escalation.*`, which are fractions (−0.05..0.2).
- `tax_rate` 0–0.6.
- 1–24 tariff periods.
- `export_cap_kw` 0–100,000.
- all capex, O&M and fuel prices bounded and finite.

**Notes (low):**

- `energy_periods[].months` and `hours` arrays have no length cap. Their values are range-checked. Only in-browser, self-inflicted DoS is possible. Optional cap at 12 and 24.
- `pvwatts.mjs` bounds `inverter_eff` at 0.90–0.99, which is the PVWatts input range. The schema allows 0.5–1. A design with `inverter_eff` 0.995 gets a 400 and falls back to the bundled profile with a notice. That is acceptable, and documented here.

## 7. Findings

| ID | Severity | File | Owner | Finding | Suggested fix |
|---|---|---|---|---|---|
| F-1 | medium | `src/content/ui.js` (`ASK_COPY`), `src/pages/Ask.jsx` | frontend-engineer (copy: proposal-copywriter) | REQ-SEC-04 AC3 is unmet: the Ask page does not warn users against pasting site data or personal information, and questions go to a third-party model | Add to `ASK_COPY`: `privacy: 'Questions are sent to our server and to Anthropic to generate the answer. Do not paste site data, customer names or other personal information.'` Render it under the disclaimer |
| F-2 | low | `netlify/functions/pvwatts.mjs` | pv-resource-modeler | The `ACCESS_CODE` comparison uses `!==`, which is not constant-time (`ask.mjs` uses SHA-256 + `timingSafeEqual`) | Reuse the `safeEqual` helper from `ask.mjs` (copy it, because functions are bundled separately) |
| F-3 | low | `netlify/functions/pvwatts.mjs` | pv-resource-modeler | Reads the whole body with `req.text()` before applying the 2 KB cap. Memory use is bounded only by the platform payload limit | Port `readCapped()` from `ask.mjs`: check `Content-Length`, then stream-count and cancel |
| F-4 | low | both functions | backend-citation-engineer, pv-resource-modeler | Function responses lack `X-Content-Type-Options: nosniff` (CDN `[[headers]]` do not apply to functions) | Add `'X-Content-Type-Options': 'nosniff'` to each function's base `HEADERS` |
| F-5 | low | `netlify/functions/pvwatts.mjs` | pv-resource-modeler | The 502 message includes the upstream status (`HTTP 403`), which shows whether the server key is valid | Return a fixed message, for example `The PV data service returned an error.` |
| F-6 | low | `netlify/functions/ask.mjs` | backend-citation-engineer | The local limiter falls back to `x-forwarded-for` (client-controlled) when `x-nf-client-connection-ip` is absent. The access-code check runs before the local limiter, so guesses are limited only by the platform `rateLimit` | Use only `x-nf-client-connection-ip` (or `context.ip`). Run the limiter before the access-code check |
| F-7 | info | `netlify.toml` | devops-release-engineer | No `[[headers]]` yet (REQ-SEC-02) | Merge §3.1 verbatim. `tests/security.test.mjs` then checks it automatically |
| F-9 | info | `netlify/functions/ask.mjs` | backend-citation-engineer | Defence in depth: the model never receives the key (it is sent only as a header, and the test checks the payload), but the answer is not scanned for env secret values before it is returned | Before returning, refuse if `input.answer` contains `env.ANTHROPIC_API_KEY` or `env.ACCESS_CODE` |
| F-8 | info | `src/engine/schema.js` | data-schema-engineer | Tariff `months`/`hours` arrays have no length cap | Add `length <= 12` / `<= 24` |

None of these leak a secret. No high or critical issues were found. `dist/` contains no key names, no key-shaped strings, no sentinel, no docs-index chunk text and no source maps.

## 7a. v2 review (2026-12-03, uncommitted v1 -> v2 working tree)

Scope: the `modelled` load tier (Study CSV path, `studyModel.js`, `schema.js`, `load.js`, `LoadTierBanner.jsx`), the optional `assumptions.capex.bess_fire_fraction_outdoor`, the privacy note moving to the footer only, and "Prepared for" on the proposal/PDF. Tests: `REG v1-feedback v2 security review` block in `tests/security.test.mjs`.

| Check | Result |
|---|---|
| Tier allow-list | `LOAD_TIERS_V1` = L1, L2, synthetic, modelled. `validateSite` rejects L3/L4 (`TIER_NOT_SUPPORTED`), case variants, whitespace, `__proto__`/`constructor`/`toString`, markup, non-strings and arrays. The engine runs `validateAll` before any calculation. The Study CSV select offers only L1, L2, modelled |
| Tier in the DOM | Rendered as React text and a `data-tier` attribute; a markup tier renders escaped |
| Input bounds | Unchanged: CSV 10 MiB, 35,136 rows, 0–100,000 kW, text 200 chars |
| Outdoor fire fraction | Optional; when present it is a full Quantity check: unit `fraction`, source pattern, finite, [0, 0.5]. NaN, ±Infinity, strings, bare numbers, wrong unit or source are rejected. Absent or `null` means "use the 0.03 default" (user, V) |
| Privacy note | Text unchanged; rendered once, in the footer on every page (`Layout.jsx`), and no longer duplicated on Resources. Still accurate against §5 item 1 and does not claim anything about Netlify platform logs |
| "Prepared for" | `sanitizeBranding` caps at 200 chars and strips control characters; the input has `maxLength={200}`; rendered as React text; the PDF is `window.print()` of the same DOM. Empty shows "Not specified" and never defaults to the site name |

| ID | Severity | File | Owner | Finding | Suggested fix |
|---|---|---|---|---|---|
| F-v2-1 | low | `src/engine/load.js` | load-resilience-analyst | `describeLoadTier(['modelled'])` returns the modelled tier because `hasOwnProperty` coerces the key. Not reachable through the app, because `validateSite` rejects non-strings first | Add `typeof tier === 'string'` to the guard |
| F-v2-2 | info | `src/engine/load.js` | load-resilience-analyst | The `LOAD_TIER` error message interpolates the tier string with no length cap (`schema.js` truncates to 40). It is rendered as text, so this is not an injection | Use `String(tier).slice(0, 40)` |

## 8. Dependency hygiene (REQ-SEC-05)

- `package.json` pins exact versions, and `package-lock.json` is committed.
- Runtime dependencies are only `react`, `react-dom` and `react-router-dom`.
- `npm audit --omit=dev` was **not run** in this review, because the sandbox does not allow registry network calls. devops-release-engineer runs it at release and records any high or critical result here.

## 9. How to re-run

- `cd app && npm run build && npx vitest run tests/security.test.mjs`. The bundle checks skip with a message if `dist/` is absent.
- For the CSP browser check, serve `dist/` with the §3.1 headers from any static server that has an SPA fallback. Then load the flows in §3.3 with `securitypolicyviolation` listeners. The scratch scripts used for the 2026-12-02 run are not part of the repo.
