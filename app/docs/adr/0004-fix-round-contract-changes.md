# ADR 0004: Contract changes from the fix round (amends ADR 0002)

- **Status:** accepted, 2026-12-02. Records changes already in the code at main 2adcf6f; it amends ADR 0002 and does not replace it.
- **Author:** systems-architect (Rosa, ARC-1)
- **Precedence tier applied:** 1 (life safety) for the genset rules and the N-1 survival flag; 2 (engineering-math correctness) for emissions netting, the shared islanded step and strict CSV parsing.
- **Basis:** fix reports (Grace F-01/F-04/F-07/F-09/F-10, Ruth F-2/F-4/F-5/F-7/F-12, Hana D-01, decisions D1/D2/D4) and the code they cite.

## Context

The fix round added fields and tightened a few interfaces. ADR 0002 still holds `result/1`: every change below **adds** something. No field was removed or renamed, so `schema_version` stays `result/1` and `site/1`, `design/1` and `assumptions/1` keep their versions too.

## Options considered

1. Bump to `result/2` and the matching input versions. This is clean on paper, but nothing breaks, and the bump would make every fixture and test churn.
2. Keep v1 and record the additions here (**chosen**). Readers that ignore unknown keys keep working. Any later removal or rename still needs a version bump.

## Decision: changes recorded

### Result (`result/1`, additive)

| Field | Type | Rule | Code |
|---|---|---|---|
| `outage.grid_forming` | boolean | `false` when the design has no grid-forming source (then served load is 0). | outage.js, index.js |
| `outage.fraction_survived_without_genset` | number 0..1 \| null | The same outage run at the goal duration with the genset failed (`genset: null`, same year-1 SOC trajectory). `null` when there is no genset. (D4, Ruth F-2) | index.js |
| `outage.genset_dependent` | boolean | `true` when the goal passes **only** with the genset. Also raises a warning on `outage.fraction_survived_without_genset`. | index.js |
| `emissions.onsite_before_kg_co2` | number | Baseline genset fuel (for example existing test runs) × kg CO2/gal [S56 H]. | emissions.js |
| `emissions.onsite_after_kg_co2` | number | Project genset fuel × kg CO2/gal. `onsite_combustion_kg_co2` is kept equal to this value for compatibility. | emissions.js |
| `emissions.onsite_delta_kg_co2` | number | after − before. May be negative. | emissions.js |
| `emissions.net_reduction_kg_co2e` | number \| null | **avoided − onsite_delta** (it was avoided − onsite). A do-nothing design therefore nets 0. `null` when there is no eGRID non-baseload factor [S31 H]. (Ruth F-5) | emissions.js |
| `finance.salvage_usd` | number | Total salvage credit in year N. Each cash-flow row also has `salvage_usd`. | finance.js |
| `finance.payback_note` | `'no_outlay'` \| `'not_within_horizon'` \| null | Explains why simple payback is `null`. | finance.js |
| `finance.tax_status` | `'taxable'` \| `'tax_exempt'` | The status that was actually applied. | finance.js |

### Design (`design/1`, optional inputs; defaults applied in `withDefaults`)

- `design.bess.grid_forming`: boolean, default `true`. Grid-forming means `present && kw > 0 && grid_forming !== false`. The same rule appears in `outage.js` and `dispatch.islandedStep` (Grace F-04).
- `design.transition`: `'break_before_make'` (default) or `'seamless'`.
- `design.genset.nfpa110_level`: 1 \| 2 \| null. `design.genset.nfpa110_class`: hours of run time on stored fuel, 0..720 \| null. These feed a tank-hours check against the NFPA 110 Class [S51 M]. Values are user input, status V (Grace F-07).
- `certifications[]` on `design.pv`, `design.bess` and `design.genset`: short text labels, at most 10 (Grace F-09). They are for display only and no calculation reads them.

### Assumptions (`assumptions/1`, optional)

- `assumptions.tax_status`: `'taxable'` \| `'tax_exempt'`. If null, finance.js infers it from `tax_rate`. `tax_exempt` also selects elective pay (§6417) in incentives (Ruth F-4).
- `assumptions.analysis_year`: an integer, 2000..2100 (validated in finance.js). Used for the `BENCHMARK_STALE` warning. Fallback: the year of `itc.begin_construction`, else `null`. It is **never read from the system clock**, so results stay deterministic (Ruth F-7).

### Interfaces

- `dispatch.islandedStep(state = { e_kwh, fuel_gal }, { pv_kw, critical_kw }, ctx = { battery, genset, strategy })` → `{ state_next, flows, served_kw, unserved_kw }`. `strategy` is `'LF'` or `'CC'` (any other value → `'LF'`). `outage.js` calls this exact step, and dispatch.test.js checks that both give the same result.
- **Worker CSV path:** `worker.parseCsvStrict` → `ingest/parseIntervalCsv` with `max_gap_fraction: 0, max_gap_hours: 0` (strict mode: any missing hour is a hard error with a row number, REQ-DAT-02) → `toSiteLoad`. This is the only CSV parser (D2). `load.parseLoadCsv` has been **removed**. ADR 0002 §0 (error-source table), §3.2 and §3.13 (worker `csv` reply) have been updated to match. `tests/acceptance/wave5.test.mjs` fails if anything under `src/` references it again.
- **eGRID table:** `src/data/egrid2023.json` [S31 H] is imported only in `emissions.js`, `with { type: 'json' }`. Plain Node 22 requires this attribute, and Vite 7 / Rollup 4 accept it. Other modules import `EGRID2023` from emissions.js (Hana D-01, Ruth F-12).
- **Sizing keeps an existing genset** (D1, Grace F-01). With `site.existing_genset.rated_kw > 0`, every candidate uses `genset: 'existing'`, giving 10 × 28 × 1 = **280** candidates. Without one, the genset options are `none` and `new`, giving **560** candidates. Removing or replacing an emergency generator is a decision for the engineer of record and the AHJ, not for the search (NFPA 110 [S51 M]).

## Consequences

- Proposals and the dashboard can show N-1 survival and the netted emissions figure without new engine work.
- `validateResult` must accept the new keys. Its tests pass at 2adcf6f.
- The NFPA 110 fields and the generator-dependence wording are not engineering or code sign-off. A licensed electrical PE and the AHJ must review them. Tax-status handling is not tax advice and needs review by a tax professional.
- Removing any of these fields later counts as a breaking change and needs `result/2`.
