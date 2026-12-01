# ADR 0001: Application stack for v1

- **Status:** accepted (v1), 2026-12-01
- **Author:** systems-architect (Rosa, ARC-1)
- **Precedence tier applied:** 2 (correctness of the engineering math) and 4 (security and privacy) over 6 (schedule). Where they tie, the simpler option wins.
- **Requirements served:** REQ-ENG-13, REQ-ENG-14, REQ-DAT-02, REQ-DASH-02, REQ-DASH-03, REQ-PRO-05, REQ-ASK-01, REQ-RES-01, REQ-SEC-01, REQ-SEC-05, REQ-BLD-01, REQ-BLD-02, REQ-BLD-04.

## Context

About 12 builders will write v1 in parallel against fixed contracts (ADR 0002). The stack has to:

- deploy on Netlify as a static SPA plus Functions [S45 H];
- run the whole engine in the browser and in Node 22 with byte-identical results (REQ-ENG-14; docs/10 §10.1, §10.7);
- work with zero API keys at build and test time (docs/10 §10.1 item 2; REQ-BLD-02 AC1);
- keep keys server-side only (REQ-SEC-01; [S45 H]);
- pass a strict CSP with `script-src 'self'` and no third-party origins (REQ-SEC-02).

Next-wave builders cannot edit `package.json`, so everything they are likely to need is installed now.

## Options considered

| Concern | Option A (chosen) | Option B | Option C | Why A |
|---|---|---|---|---|
| UI framework | **React 18 + Vite 7 SPA** | Next.js (SSR) | Svelte/SvelteKit | Matches docs/10 §10.2. SSR adds server complexity for no benefit. The team's skills assume React. |
| Routing | **react-router-dom 7 in library mode** (`BrowserRouter`, `Routes`) | react-router-dom 6.30 | Hand-rolled hash router | The 6.x line has a **high** advisory in `npm audit` (open redirect, ReDoS; fixed only in 7.18.3+). 7.x library mode keeps the v6 API we need and supports React ≥ 18. |
| Language | **Plain ES modules (`.js`/`.jsx`) with JSDoc types** | TypeScript | | No compile step to keep in sync. Engine files run unchanged in Node tests and in the Worker. JSDoc gives editor hints. |
| Engine runtime | **Pure ES modules on typed arrays, run in a module Web Worker** | Python/pvlib server | WASM | docs/10 §10.2. No server cost or cold starts. One code path for the browser and Node (REQ-ENG-14). |
| Charts | **Hand-rolled SVG React components** (no chart library) | Recharts / Chart.js (pinned) | D3 | Six charts (REQ-DASH-02) are lines, bars and a scatter. Hand-rolled SVG means zero runtime dependencies and no CSP surprises (no injected `<style>`, no canvas). It renders with real text for print and gives full control of the second, non-colour encoding (patterns, markers) and of `role="img"` plus table fallbacks (REQ-DASH-03). docs/10 §10.2 suggested a library for speed. We trade some build time for a smaller bundle and full control. |
| PDF | **Browser print-to-PDF with `src/proposal/print.css`** | jsPDF / pdf-lib | Server headless Chrome | REQ-PRO-05 and docs/10 §10.2. No dependency and no network. Faithful to the web proposal. An optional PDF library is a *could*, deferred to v2. |
| CSV parsing | **Hand-rolled parser in `src/engine/load.js`** | PapaParse | | One fixed format (`timestamp_lst,site_kw[,critical_kw]`) with strict row-level errors (REQ-DAT-02). A generic parser would coerce silently. |
| Tests | **Vitest 5** (node + jsdom projects) + Testing Library | Node built-in `node --test` | Jest | See *Conflict* below. Vitest runs the same ESM engine files as Vite (no transpile drift). jsdom covers React components, and one runner covers both. |
| Netlify Functions | **Functions v2, ESM `.mjs`, `export default async (req, context)` + `export const config = { path }`** | Functions v1 `handler(event)` | Edge Functions | [S45 H]. `config.path` serves `/api/*` without redirects. Node runtime, with `process.env` for keys. Edge runtime (Deno) is unnecessary. |
| TOML parsing (tests) | **smol-toml** (dev) | Regex | @iarna/toml (unmaintained) | REQ-SEC-02 AC1 and REQ-BLD-01 AC1 parse `netlify.toml` in tests. Small, zero-dependency, maintained. |
| Accessibility checks | **axe-core** (dev) | none | | REQ-DASH-03 AC2 says "if available in CI". It now is, so the check can run in jsdom. |
| UI E2E | **Playwright, installed globally** (not in package.json) | | | The brief says not to add it. The REQ-BLD-02 Playwright smoke is a *should*. |

### Conflict flagged: test runner

docs/10 §10.2 and REQ-BLD-02 name Node's built-in runner (`node --test`). The orchestrator's brief names Vitest. **Decision: Vitest.**

- React component tests (REQ-DASH-01 AC1, REQ-ASK-05, REQ-PRO-01 AC1) need a DOM and JSX transform. `node --test` would need a second toolchain for them.
- Vitest uses the same module resolution as Vite, so the tested engine is the shipped engine.

Engine tests should still avoid Vitest-only APIs beyond `describe/it/expect/vi` where practical. Precedence tier 6 (schedule/simplicity), with no effect on tiers 1–4. **Product-manager:** please update the REQ-BLD-02 wording ("`npm test` (Vitest)").

## Decision: pinned versions

All versions are **exact** (no `^`/`~`), with `package-lock.json` committed. Each was chosen as the newest patched release on a supported line that installs cleanly with npm 10.9 (Node 22) and gives `npm audit`: **0 vulnerabilities** (2026-12-01).

| Package | Version | Kind | Purpose | Official docs |
|---|---|---|---|---|
| react | 18.3.1 | runtime | UI library | https://18.react.dev/ |
| react-dom | 18.3.1 | runtime | DOM renderer | https://18.react.dev/reference/react-dom |
| react-router-dom | 7.18.7 | runtime | Client-side routing (library mode) | https://reactrouter.com/home |
| vite | 7.3.8 | dev | Dev server and production bundler | https://vite.dev/guide/ |
| @vitejs/plugin-react | 5.2.0 | dev | JSX transform / Fast Refresh for Vite | https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react |
| vitest | 5.1.2 | dev | Test runner (`npm test`) | https://vitest.dev/guide/ |
| jsdom | 27.4.0 | dev | DOM environment for `*.test.jsx` | https://github.com/jsdom/jsdom |
| @testing-library/react | 16.3.3 | dev | Render/query React components in tests | https://testing-library.com/docs/react-testing-library/intro/ |
| @testing-library/dom | 10.4.2 | dev | Peer of the above; DOM queries | https://testing-library.com/docs/dom-testing-library/intro/ |
| @testing-library/jest-dom | 6.9.1 | dev | DOM matchers (`toHaveTextContent`, …) | https://github.com/testing-library/jest-dom |
| @testing-library/user-event | 14.6.13 | dev | Realistic keyboard/mouse events (REQ-DAT-01 AC4) | https://testing-library.com/docs/user-event/intro/ |
| axe-core | 4.14.1 | dev | Automated accessibility checks (REQ-DASH-03 AC2) | https://github.com/dequelabs/axe-core |
| smol-toml | 1.9.1 | dev | Parse `netlify.toml` in header/config tests | https://github.com/squirrelchat/smol-toml |

Platform (not npm dependencies, still listed on the Resources page):

- Node.js 22: https://nodejs.org/docs/latest-v22.x/api/
- Netlify Functions [S45 H]: https://docs.netlify.com/functions/overview/
- Netlify file-based configuration: https://docs.netlify.com/configure-builds/file-based-configuration/
- Playwright (global): https://playwright.dev/docs/intro

### Versions rejected during install (recorded so nobody "upgrades" into them)

- **react-router-dom 6.30.6:** `npm audit` high (GHSA-wrjc-x8rr-h8h6, GHSA-x8j4-g9rr-8j87 and others); fixed in 7.18.3+.
- **vitest 4.0.18:** moderate advisories in `@vitest/mocker` ≤ 4.1.11 (GHSA-82fw-gwwq-j7x9, GHSA-qxg6-89mg-rqv8).
- **vitest 4.1.10–4.1.12, 5.0.5, 5.1.1:** npm 10.9.9 crashes during peer-set resolution (`Cannot read properties of null (reading 'edgesOut')`). 5.1.2 installs cleanly.
- **@testing-library/jest-dom 6.10.0:** deprecated upstream ("incorrect minor release with breaking changes; use 6.9.1").
- **React 19:** the brief fixes React 18. React 18.3.1 is the final 18.x.

### npm scripts (contract for devops and QA)

| Script | Does | Notes |
|---|---|---|
| `dev` | `vite` on port 5173 | `netlify dev` (port 8888) proxies it and serves functions |
| `build` | `npm run build:docs-index && vite build` | |
| `build:docs-index` | Runs `node scripts/build-docs-index.mjs` **if the file exists**, else prints a skip warning | Tolerant only until backend-citation-engineer adds the script. Once it exists, any failure fails the build. |
| `preview` | `vite preview` | |
| `test` | `vitest run` | Projects: `node` (`tests/**/*.test.{js,mjs}`, `src/**/*.test.{js,mjs}`) and `dom` (`tests/**/*.test.jsx`, `src/**/*.test.jsx`, jsdom + jest-dom) |
| `check` | `npm test && npm run build && npm run check:secrets && npm run check:headers` | The full release gate |
| `check:secrets` | Fails with `MISSING app/scripts/scan-secrets.mjs (owner: devops-release-engineer)` until that script exists, then runs it | Never silently skipped |
| `check:headers` | Same pattern for `app/scripts/check-headers.mjs` | Never silently skipped |

### Build configuration decisions

- `vite.config.js`:
  - `envPrefix: 'MGFS_PUBLIC_'`. The default `VITE_` prefix is disabled, so a mis-named `VITE_ANTHROPIC_API_KEY` is never inlined into `dist/` (REQ-SEC-01).
  - `sourcemap: false`.
  - `worker.format: 'es'`.
  - `target: 'es2022'`.
- `vitest.config.js` merges the Vite config, so the JSX transform is identical in tests.
- `vitest.setup.dom.js` loads jest-dom matchers and cleanup for the `dom` project only.

## Consequences

- **Good:**
  - Three runtime dependencies. The bundle budget (REQ-BLD-04: 500 kB gzip) has wide headroom: the scaffold is 60 kB gzip.
  - No dependency needs a key or the network at build.
  - CSP stays `'self'`-only.
  - One test runner for engine, functions and UI.
- **Cost:**
  - Charts are hand-built, so charts-dashboard-engineer writes the axes, ticks and legends (a small shared `src/charts/svg/` helper is recommended).
  - The engine has no type checker. JSDoc plus the schema validator (ADR 0002 §2) and tests carry that load.
- **Lock-in:** low. Engine modules are framework-free ES modules. Only `src/pages`, `src/components`, `src/charts` and `src/proposal` depend on React.
- **Supply chain (REQ-SEC-05):** the only install script in the tree is `esbuild`'s postinstall, which downloads its platform binary. It is a known, expected transitive dependency of Vite.
- **Ownership gaps:** `vite.config.js`, `vitest.config.js`, `vitest.setup.dom.js`, `src/main.jsx` and `app/.gitignore` are not in the roster's ownership table. ADR 0003 §6 lists them for meta-agent to assign.

## Revisit triggers

Revisit this ADR if any of these happens:

1. `npm audit --omit=dev` reports a high/critical issue that has no patch on the pinned major.
2. The initial JS bundle exceeds 400 kB gzip (80 % of the REQ-BLD-04 budget).
3. A single 8,760-h run exceeds 100 ms in Node 22, or the sizing search exceeds 3 s (REQ-ENG-13, REQ-BLD-04). Then consider WASM or a coarser search, not a server.
4. Hand-rolled charts slip more than one round. Then adopt one pinned library that does not inject inline styles (re-check the CSP).
5. A v2 feature needs SSR or server persistence (V2-12). Then write a new ADR, not an amendment.
6. React 18 leaves security support. Then migrate to React 19 (react-router 7 already supports it).
