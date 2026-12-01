# ADR 0003: Netlify deployment shape and API-key isolation

- **Status:** accepted (v1), 2026-12-01
- **Author:** systems-architect (Rosa, ARC-1). From here on, devops-release-engineer owns `netlify.toml` and security-privacy-engineer owns the header and secret-scan tests.
- **Precedence tier applied:** 4 (security and privacy) over 5–6 (usability, schedule). Key isolation is non-negotiable (team rule 3).
- **Requirements served:** REQ-BLD-01, REQ-BLD-02, REQ-SEC-01, REQ-SEC-02, REQ-SEC-04, REQ-ASK-01, REQ-ASK-04, REQ-ENG-03. Sources: docs/10 §10.1, §10.5–10.7; [S45 H] Netlify Functions docs; [S46 H] OWASP LLM Top 10.

## Context

- The Studio must:
  - deploy on Netlify from `main`, with `netlify.toml` at the repo root (PM decision) and the app in `app/`;
  - work with **no keys** for everything except the cited Q&A (`ANTHROPIC_API_KEY`) and opt-in live PV (`NREL_API_KEY`);
  - never ship either key, or the server-only docs index, in `dist/`.
- Agents never deploy (team rule 6).

## Options considered

| # | Option | Verdict |
|---|---|---|
| A | **Static SPA (`dist/`) + Netlify Functions v2 (`.mjs`, `config.path = /api/*`); keys only in function `process.env`** | **Chosen** |
| B | Browser calls Anthropic/NREL directly with a `VITE_` key | Rejected: the key would be in the bundle (docs/10 §10.2, REQ-SEC-01). |
| C | Functions v1 (`exports.handler`) + `[[redirects]] /api/* → /.netlify/functions/:splat` | Rejected: needs an extra redirect, the older API, and no `config.rateLimit`. |
| D | Edge Functions (Deno) | Rejected: a different runtime from the Node tests, and no benefit for two low-traffic endpoints. |
| E | Separate backend host | Rejected: hosting cost and a second deploy target (docs/10 §10.2). |

## Decision

### 1. Repository and build shape

```
/netlify.toml                    ← build config (base = "app")
/docs/*.md                       ← research corpus; read at build by app/scripts/build-docs-index.mjs (../docs)
/app/package.json, package-lock.json, vite.config.js, vitest.config.js
/app/index.html, src/**          ← client (bundled into dist/)
/app/netlify/functions/ask.mjs, pvwatts.mjs   ← server only
/app/server-data/docs-index.mjs  ← server only, generated at build, bundled into ask.mjs
/app/dist/                       ← publish dir (git-ignored)
```

The initial `netlify.toml` (written by this ADR) contains:

- `[build] base = "app"`, `command = "npm run build"`, `publish = "dist"` and `functions = "netlify/functions"`. These paths are relative to `base`.
- `[build.environment] NODE_VERSION = "22"`. `package.json` also has `"engines": { "node": ">=22" }`. Devops may add `app/.nvmrc` containing `22`.
- `[functions] node_bundler = "esbuild"`.
- `[dev]` for `netlify dev`: it proxies Vite on port 5173 and serves on port 8888.
- `[[redirects]] from = "/*" to = "/index.html" status = 200` as the SPA fallback (REQ-BLD-01 AC3).
- **No `/api/*` redirect.** Each function declares `export const config = { path: "/api/<name>" }`. Path-configured functions match before redirects, so `/api/ask` and `/api/pvwatts` are never swallowed by the SPA fallback.
  - REQ-BLD-01's "/api/* routed to functions" is satisfied by `config.path`. A devops/QA test should assert it on the function sources, not on `netlify.toml`.
- `[[headers]]` are **left to devops-release-engineer** (REQ-SEC-02). There is a TODO in the file.

Netlify clones the full repository, so `../docs` is readable during the build. The docs-index script must resolve paths from its own location (`new URL('../../docs/', import.meta.url)`), not from `process.cwd()`.

### 2. Key isolation rules (the contract for every function author)

1. Read `ANTHROPIC_API_KEY`, `NREL_API_KEY` and `ACCESS_CODE` **only** inside the handler: `process.env.X` inside the default export, passed to `handle(req, { env })`.
   - Never read them at module top level, never log them, never echo them in errors.
2. A missing key returns `503 { error: { code: "NOT_CONFIGURED", message } }` with **no outbound fetch** (REQ-ASK-04 AC4). The rest of the app is unaffected.
3. **Client code never imports** from `netlify/functions/` or `server-data/` (REQ-SEC-01 AC3). Security adds a static-import test over `src/**`.
4. **The Vite env prefix is `MGFS_PUBLIC_`** (ADR 0001). `VITE_*` variables are not exposed. No secret may ever carry the `MGFS_PUBLIC_` prefix. v1 needs no client env vars at all.
5. `sourcemap: false` in production builds.
6. `.env` and `.env.*` are git-ignored (`app/.gitignore`). Keys are set in the Netlify UI with **"Contains secret values"** ticked [S45 H] (docs/10 §10.6). They are scoped to Functions, not Builds, because the build needs no key.
7. The server-only docs index carries a **sentinel string** (`MGFS_SERVER_INDEX_SENTINEL_7f3a`, ADR 0002 §8).
   - `app/scripts/scan-secrets.mjs` (devops/security) fails the release on any `dist/` hit for:
     - the sentinel;
     - `sk-ant`;
     - `ANTHROPIC_API_KEY` or `NREL_API_KEY`;
     - a generic `[A-Za-z0-9_-]{40,}` key regex. Hashed asset filenames are allowlisted.
   - Function bundles under `.netlify/` are not scanned, because they are server-side.
8. Function hardening, per the netlify-functions skill [S45 H], [S46 H]:
   - POST only;
   - JSON content type;
   - body caps (4 KB for ask, 2 KB for pvwatts);
   - an upstream `AbortController` timeout (20 s for ask, 10 s for pvwatts) below the synchronous function limit;
   - bounded `max_tokens`;
   - `config.rateLimit` per IP;
   - an optional `X-Access-Code` gate;
   - `Cache-Control: no-store` on every response.
9. **Network surface (REQ-SEC-04):** the browser talks only to its own origin: static assets, `/api/ask`, and `/api/pvwatts` after consent. The CSP `connect-src 'self'` enforces this. Upstream calls to `api.anthropic.com` and `developer.nlr.gov` happen only server-side, from functions.

### 3. Tests that make this ADR enforceable (owners)

| Test | Owner | REQ |
|---|---|---|
| `netlify.toml` parses (smol-toml) and has `base=app`, `publish=dist`, `functions=netlify/functions`, `NODE_VERSION=22`, SPA redirect, and the headers of REQ-SEC-02 | devops-release-engineer (`app/scripts/check-headers.mjs`) + security-privacy-engineer (`tests/security.test.mjs`) | REQ-BLD-01 AC1, REQ-SEC-02 AC1 |
| `dist/` secret + sentinel scan; an injected `sk-ant-test` makes it fail | devops (`app/scripts/scan-secrets.mjs`) + security | REQ-SEC-01 AC1, REQ-BLD-02 AC2 |
| No `src/**` import of `netlify/functions` or `server-data` | security-privacy-engineer | REQ-SEC-01 AC3 |
| Functions read keys only inside handlers; missing key → 503 and no fetch (mocked) | backend-citation-engineer, pv-resource-modeler | REQ-ASK-04 AC4, REQ-ENG-03 AC3/4 |
| `config.path` equals `/api/ask` and `/api/pvwatts` | backend-citation-engineer, pv-resource-modeler | REQ-BLD-01 |

The release gate is `npm run check`: test → build → `check:secrets` → `check:headers`. Missing scripts fail loudly (ADR 0001).

### 4. Local development

- `cd app && npm ci && npm run dev` runs the UI only. The engine, dashboard and proposal all work with no keys.
- `netlify dev` (global Netlify CLI, run from `app/` or the repo root) serves functions at `/api/*`, with keys from a local, git-ignored `.env`.
- Agents never run `netlify deploy`, `netlify link` or `netlify init`.

### 5. Consequences

- **Good:** one origin, so there is no CORS, the CSP is simple, and keys never touch the client. The app degrades gracefully: without keys, only the Q&A page shows "Q&A not configured". Live PV is opt-in, with a fallback.
- **Cost:**
  - In-memory rate limiting is per function instance. `config.rateLimit` is Netlify's platform feature, configured per function [S45 H]. Exact semantics should be confirmed against the current Netlify docs (see *New sources*).
  - The docs index adds bundle size to `ask.mjs` only, not to `dist/`.
- **Risk:** the tolerant `build:docs-index` step (ADR 0001) means a build without the script still succeeds, but `/api/ask` would then fail to bundle once `ask.mjs` exists. Backend must add the script in the same round as `ask.mjs`.

### 6. Files outside my ownership created as scaffold (handed to their owners)

| File | Handed to | State |
|---|---|---|
| `app/index.html` | frontend-engineer | Minimal shell: no inline script, no third-party origins (REQ-SEC-02 AC2) |
| `app/src/main.jsx` | frontend-engineer (proposed owner) | Mounts `<App/>` in `BrowserRouter` + StrictMode |
| `app/src/App.jsx` | frontend-engineer | Placeholder routes `/`, `/resources`, `*` |
| `app/tests/scaffold.smoke.test.jsx` | qa-test-engineer | Renders App; asserts exact-pinned deps. Keep or fold into QA's suite. |
| `app/vite.config.js`, `app/vitest.config.js`, `app/vitest.setup.dom.js`, `app/.gitignore` | systems-architect (proposed); security reviews `vite.config.js` | ADR 0001 |
| `.gitkeep` in `src/{engine,data/pv,data/sample-site,pages,components,charts,proposal,content,styles}`, `scripts/`, `netlify/functions/`, `server-data/` | each folder's owner | Delete when the first real file lands |

### 7. Revisit triggers

- Netlify changes the Functions v2 `config.path` / `rateLimit` API, or the synchronous time limit drops below the 20 s upstream timeout.
- A v2 feature needs server persistence or accounts (V2-12). That needs a new privacy review and a new ADR.
- Any secret-scan hit in `dist/` on a release candidate. Stop the release and root-cause it before changing this ADR.
