# Release notes

Owner: `product-manager`. Release notes are written from passing test evidence and the red-team review; nothing here is a claim until `npm test` and `npm run build` pass. Agents never deploy; Netlify deploys when a human pushes to `main`.

## v1.0.0 (unreleased, scope defined 2026-12-01)

**Scope:** see `requirements.md`. 51 requirements across engine, economics, site data, dashboard, proposal, cited Q&A, resources, security and build, plus 12 negative requirements.

**Status by requirement:** not yet built. QA fills the test column in the trace table, and this section is completed at release.

**Known limitations to state at release**
- Screening estimate; engineering studies are still required. Not tax, legal or engineering advice.
- Deterministic outage survival over one typical-meteorological-year; genset fail-to-start/fail-to-run is not modelled (v2).
- Demand savings are an upper bound (perfect foresight within the month).
- ITC rules follow docs/07 as of 2026-12-01; re-verify before relying on them.
- Storage ITC for construction beginning 2034 or later returns 0 with a warning until the phase-down schedule is sourced (OI-1).

**Needs for release:** red-team numbers audit passes; security header and secret-scan tests pass; README deploy steps verified by a human.

## v2 (backlog)
See section 5 of `requirements.md`.
