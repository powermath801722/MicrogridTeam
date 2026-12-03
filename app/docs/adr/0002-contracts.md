# ADR 0002: Module interfaces and data contracts (v1)

- **Status:** accepted (v1), 2026-12-01. Changes need a new revision of this ADR, with the orchestrator's agreement.
- **Amended by:** [ADR 0004](0004-fix-round-contract-changes.md) (fix-round additions, 2026-12-02).
- **Author:** systems-architect (Rosa, ARC-1)
- **Precedence tier applied:** 2 (engineering-math correctness) for units, time base and determinism; 4 (security) for function I/O.
- **Basis:** docs/10 §10.3 (schemas), §10.4 (Q&A), §10.7 (failure modes); docs/06 §6.2–6.5; app/docs/requirements.md (REQ IDs cited inline).

Every builder codes against this file in parallel. If something you need is missing, do this:

1. Add it **inside your own module** with a name that cannot collide.
2. Report it under *Cross-team impacts*.
3. Don't change another owner's signature.

---

## 0. Global conventions (apply to every module)

### 0.1 Time base

- One year = **8,760 hourly steps**. Index `h = 0` is **Jan 1 00:00–01:00 local standard time (LST), hour-beginning**. There is no DST ever (REQ-ENG-01, REQ-NEG-03).
- The calendar year is `site.load.year` (default 2025, non-leap). Leap-year CSVs drop Feb 29 in `load.js` (A-3).
- A value `x_kw[h]` is the average power over hour `h`. Energy in that hour is `x_kw[h] × 1 h`, so **kW and kWh/h are numerically equal**. Sums of hourly kW are kWh.
- Project years are **1-based**: `year = 1 … horizon_years`. Cash-flow index `0` is the construction year (capex, ITC timing per finance.js).

### 0.2 Units and naming

- Plain numeric fields carry their unit as a **name suffix**:
  - `_kw`, `_kwh`, `_kwdc`, `_kwac`, `_usd`, `_usd_per_kwh`, `_usd_per_kw`, `_usd_per_wdc`, `_gal`, `_h`, `_m2`, `_deg`, `_kg_co2e`, `_lb_per_mwh`, `_years`.
- **Fractions are 0–1**, never percent. For example, a discount rate of 7 % is `0.07`, unit `"fraction"`. The single exception is the imported tariff file's `escalation_pct_yr` (§1.3). It is converted once, in the sample-site/tariff loader.
- Allowed `unit` strings for Quantities (`schema.js` exports them as `UNITS`; anything else is rejected, never coerced, per the schema-contracts skill):
  - power and energy: `kW`, `kWdc`, `kWac`, `kWh`, `kWh/kWdc`
  - ratios: `fraction`, `ratio`, `fraction/yr`, `fraction/FEC`
  - money: `USD`, `USD/Wdc`, `USD/Wac`, `USD/kWh`, `USD/kW`, `USD/kW-yr`, `USD/kWdc-yr`, `USD/gal`, `fraction-of-capex/yr`
  - fuel: `gal`, `gal/h/kW`, `gal/kWh`
  - time: `h`, `h/yr`, `yr`, `year-index`
  - geometry: `m2`, `kWdc/m2`, `deg`
  - emissions: `lb/MWh`, `kg/gal`
  - money per energy: `USD/kWh-unserved`
- Dates are ISO strings `"YYYY-MM-DD"`, compared **lexicographically**. The engine never parses them into `Date` objects.

### 0.3 Quantity (provenance) object

```js
/** @typedef {{ value: number|string|boolean|null, unit: string, source: string, note?: string }} Quantity */
// source matches /^(S\d\d|user|quote)$/  (REQ-ENG-15)
```

What is a Quantity and what is a plain number:

- **Every field that has a default in `src/data/defaults.js` is a Quantity.** That covers efficiencies, ratios, costs, rates, fade rates, thresholds and so on.
- **Decision variables and measured facts are plain numbers**, with the unit in the field name. Examples: `pv.kwdc`, `bess.kwh_usable`, `genset.rated_kw`, `location.lat_deg`, `roof_area_m2`, the load series.
  - They get source `"user"` (or `"S##"` for sample sites, citing the artifact) in `Result.provenance[]`.
- **Only `schema.js` and the composition function (`src/engine/index.js`) handle Quantity objects.**
  - Every other engine module takes **plain unwrapped numbers** in a params object.
  - That keeps them trivial to unit-test.
- A user override replaces the whole Quantity:
  - `{ value: 480, unit: "USD/kWh", source: "quote" }` for a vendor quote (REQ-ECO-01 AC4)
  - or `source: "user"` for a user assumption.

### 0.4 Determinism rules (REQ-ENG-14)

1. Forbidden anywhere under `src/engine/`: `Date.now`, `new Date()` with no args, `Math.random`, `performance.now`, `fetch`, `XMLHttpRequest`, `import ... 'anthropic'`, `crypto.getRandomValues`, `Intl.*`, `toLocaleString`. QA adds a grep test for these.
   - `new Date(Date.UTC(y, m, d))` with literal or argument values is allowed (it is deterministic), but only inside `time.js`.
2. **No randomness in the v1 engine.** Any randomness elsewhere (sample-site generators, property tests) uses an explicitly seeded PRNG. Use **mulberry32** with the seed written next to the call and in the file header.
   - Property tests record their seed in the test name.
3. Iterate arrays and plain objects in a **fixed, documented order**. Never iterate a `Set`/`Map` whose insertion order depends on input data when that order affects output.
4. **Never round inside the engine.**
   - Rounding happens only in display/proposal code (`src/proposal/format.js`, `src/charts/`).
   - Avoid `toFixed` in the engine.
5. Prefer `+ − × ÷` and `Math.min/max/abs/floor/sqrt` (IEEE-exact). Avoid `Math.pow/exp/log/sin/cos` in hot hourly loops where a closed form exists, because those are not guaranteed bit-identical across JS engines. Where they are needed (for example √η in the battery), compute them **once per run** from inputs.
   - Golden hashes are defined for **Node 22 (V8)**. Chrome Workers are also V8.
6. `runAnalysis` is pure. It does not mutate its arguments (callers may freeze them), and its output depends only on its arguments.
7. The Result is plain JSON:
   - hourly series are `number[]` (converted from typed arrays at the end of composition);
   - no `NaN`/`Infinity` (an engine error instead);
   - no `undefined` values (use `null`).
   - Key order is fixed by construction, so `JSON.stringify(result)` is canonical. QA hashes that with SHA-256 in tests (`node:crypto`).

### 0.5 Error-handling convention

There are three channels. Never use `alert`, `console.error` as control flow, or silent coercion.

| Channel | Shape | Used for | Who |
|---|---|---|---|
| **Validation errors** (returned) | `{ ok: false, errors: ValidationError[] }` | Bad user input: bounds, missing required fields, bad CSV rows, unknown units | `schema.js`, `ingest/index.js` (`parseIntervalCsv`, strict via `worker.parseCsvStrict`; ADR 0004), `tariff.js` (`validateTariff`) |
| **EngineError** (thrown) | `class EngineError extends Error { code; path; details }` | Contract violations *inside* the engine (wrong array length, NaN produced, impossible state). These are bugs, not user errors. | Any engine module. `index.js` catches them and converts them to `{ ok:false, errors:[{code:'ENGINE_'+code, …}] }`. |
| **Warnings** (returned in Result) | `Warning` | Non-blocking findings: clipped critical load, solar deadline, permit flag, boundary optimum, degradation off, pack-price guard | Every module returns `warnings: Warning[]` and `index.js` concatenates them in module order |

```js
/** @typedef {{ code: string, path: string, message: string, row?: number, line?: number, bound?: {min:number,max:number}, value?: any }} ValidationError */
/** @typedef {{ code: string, severity: 'info'|'warn'|'block', module: string, message: string, result_key?: string }} Warning */
```

- `code` is `UPPER_SNAKE`, stable and testable. Examples: `OUT_OF_RANGE`, `REQUIRED`, `TYPE`, `UNKNOWN_UNIT`, `BAD_SOURCE`, `LENGTH`, `CONSTRAINT`, `CSV_ROW_COUNT`, `CSV_NON_NUMERIC`, `CSV_NEGATIVE`, `CSV_GAP`, `CSV_TOO_LARGE`, `CRITICAL_LOAD_REQUIRED`, `EGRID_SUBREGION_REQUIRED`, `GENSET_TANK_REQUIRED`.
- `path` is a dotted path from the top-level object, prefixed with `site.`, `design.` or `assumptions.`. Example: `design.bess.kwh_usable`.
- `message` is plain English, with the field name and bound included (REQ-SEC-03 AC1). The UI renders it as text.
- `severity: 'block'` warnings are not allowed in a successful Result. Anything that must block is a validation error.
- `EngineError` and the validation helpers live in **`src/engine/errors.js`** (owner: data-schema-engineer): `export class EngineError`, `export function vErr(code, path, message, extra) → ValidationError`, `export function warn(code, module, message, extra) → Warning`.
- **Netlify Functions** return JSON `{ error: { code, message } }` with an HTTP status (§8, §9), always with `Content-Type: application/json` and `Cache-Control: no-store`. They never leak stack traces, upstream bodies or env values.
- **UI:** validation errors render inline next to the field (`aria-describedby`; REQ-DAT-01). Engine errors and function errors render as a dismissible alert with `code` + `message`. Refusals from `/api/ask` are **not** errors (REQ-ASK-03 AC3).

---

## 1. Input schemas (owner: data-schema-engineer, `src/engine/schema.js`)

### 1.1 `schema.js` exports

```js
export const SCHEMA_VERSIONS = { site: 'site/1', design: 'design/1', assumptions: 'assumptions/1', result: 'result/1' };
export const UNITS;                         // frozen array of allowed unit strings (§0.2)
export const BOUNDS;                        // { 'design.pv.kwdc': {min:0,max:5000}, ... } every numeric path (REQ-SEC-03)
export const CSV_MAX_BYTES = 10 * 1024 * 1024;
export const TEXT_MAX_CHARS = 200;
export function q(value, unit, source, note) → Quantity      // throws EngineError on unknown unit/bad source
export function val(qOrNumber) → number|string|boolean|null  // unwraps a Quantity, passes plain values through
export function isQuantity(x) → boolean
export function validateSite(site) → { ok: true } | { ok: false, errors: ValidationError[] }
export function validateDesign(design, site?) → same            // site lets it check roof limit, critical-load presence
export function validateAssumptions(assumptions) → same
export function validateAll(site, design, assumptions) → { ok, errors }   // concatenates in that order
```

`BOUNDS` are the REQ-SEC-03 values. Viktor (security-privacy-engineer) confirms them (A-2). The same `BOUNDS` object is imported by the UI (form `min`/`max`), the worker and the functions.

### 1.2 Site

```js
{
  schema_version: 'site/1',
  id: 'bayview-clinic',                 // slug [a-z0-9-]{1,64}
  name: 'Bayview Community Health Center',  // ≤ 200 chars
  synthetic: true,                      // true ⇒ 'SYNTHETIC SAMPLE' banners (REQ-DAT-03)
  location: {
    lat_deg: 27.95, lon_deg: -82.46,    // −90..90, −180..180
    utc_offset_h: -5,                   // LST offset; integer −12..14. PVWatts alignment only
    egrid_subregion: 'FRCC',            // REQUIRED; key in egrid2023.json (REQ-ECO-07 AC4)
  },
  building: { type: 'clinic', floor_area_m2: 3716 },   // type ∈ clinic|school|water_treatment|office|warehouse|other
  roof_area_m2: 2600,                   // usable roof; PV limit = roof_area_m2 × pv_density (Quantity, 0.18 kWdc/m2)
  carport_spaces: 60,                   // 0 = none
  load: {
    tier: 'synthetic',                  // 'L1'|'L2'|'synthetic'  (L3/L4 rejected in v1: REQ-NEG-02)
    year: 2025,                         // calendar year for weekdays; non-leap
    source_label: 'docs/artifacts/sample-site-load-8760.csv (synthetic, seed 21)',
    hourly_kw: number[8760],            // ≥ 0, ≤ 100000; Float64Array also accepted by the engine
  },
  critical: {
    mode: 'series',                     // 'percent'|'flat_kw'|'series'; REQUIRED (REQ-ENG-04 AC2)
    percent: Quantity|null,             // mode 'percent': {value:0.45, unit:'fraction', source:'user'}
    flat_kw: number|null,               // mode 'flat_kw'
    hourly_kw: number[8760]|null,       // mode 'series'
  },
  tariff: Tariff,                       // §1.3
  existing_genset: null | { rated_kw: 150, tank_gal: 500, fuel: 'diesel', permit_class: 'emergency_only', install_year: 2009 },
                                        // permit_class ∈ 'emergency_only'|'non_emergency_tier4'
  resilience_goal: { duration_h: 72, min_fraction_survived: 0.90 },  // 1..336 h; 0..1
  pv: {
    profile_id: 'fl-tampa-tmy',         // key in src/data/pv/index.js
    profile: PvProfile|null,            // inline override (live PVWatts result, §9); null ⇒ bundled
    live_requested: false,              // true only after the consent control was ticked (REQ-ENG-03); with profile null ⇒ PV_LIVE_FALLBACK warning
  },
}
```

### 1.3 Tariff (the `docs/artifacts/sample-tariff.json` format, adopted verbatim + `schema_version`)

```js
{
  schema_version: 'tariff/1',
  name: 'Illustrative GS-2 TOU (Florida-like)', illustrative: true, currency: 'USD',
  fixed_monthly: 85.0,                                  // USD/month
  energy_periods: [                                     // first match wins, in array order; exactly one {default:true}
    { id: 'on_peak', rate_kwh: 0.165, months: [4..10], weekdays_only: true, hours: [12..20] },  // months 1–12, hours 0–23 hour-beginning LST
    { id: 'off_peak', rate_kwh: 0.082, default: true },
  ],
  demand: { facility_rate_kw: 9.50, on_peak_rate_kw: 7.25, on_peak_period_ids: ['on_peak', ...], ratchet: null },  // USD/kW-month
  export: { mode: 'net_billing', rate_kwh: 0.045 },     // mode ∈ 'net_metering'|'net_billing'|'none'
  escalation_pct_yr: 2.5,                               // PERCENT (file format). Loader sets assumptions.escalation.electricity = q(0.025,'fraction/yr',…)
  time_basis: 'local standard time, hour-beginning',
}
```

Holidays are not modelled in v1 (they are treated as weekdays). `tariff.js` emits warning `TARIFF_HOLIDAYS_NOT_MODELLED` (info).

### 1.4 Design

Sizes are plain numbers; parameters with defaults are Quantities.

```js
{
  schema_version: 'design/1',
  pv: {
    kwdc: 400,                              // 0..5000; 0 = no PV
    mount: 'roof',                          // 'roof'|'carport'
    dc_ac_ratio: Quantity,                  // 1.2 ratio [S13 H]
    system_loss: Quantity,                  // 0.14 fraction [S13 H]
    inverter_eff: Quantity,                 // 0.96 fraction [S11 H]
  },
  bess: {
    kwh_nameplate: 1100, kwh_usable: 1000,  // both REQUIRED when kw > 0; usable ≤ nameplate (REQ-ENG-05 AC4, REQ-NEG-07)
    kw: 250,                                // 0 = no battery (then kwh_* must be 0)
    rte_ac: Quantity,                       // 0.88 fraction, range 0.80–0.92 [S38 H]
    soc_min: Quantity, soc_max: Quantity,   // 0.10 / 1.00 fraction OF USABLE energy (see §3.4 note)
    resilience_soc_floor: Quantity|null,    // fraction of usable; null = none
    aux_fraction: Quantity,                 // 0.005 'fraction' → aux_kw = aux_fraction × kwh_nameplate (continuous)
    siting: 'outdoor',                      // 'outdoor'|'indoor' (indoor ⇒ fire-protection capex line, REQ-PRO-01 AC3)
  },
  genset: {
    source: 'existing',                     // 'none'|'existing'|'new'
    rated_kw: 150, tank_gal: 500,           // tank REQUIRED when rated_kw > 0 (REQ-ENG-07 AC4)
    fuel: 'diesel',                         // 'diesel'|'natural_gas'
    f0_gal_per_h_per_kw: Quantity,          // 0.0066 gal/h/kW [S21 M]
    f1_gal_per_kwh: Quantity,               // 0.068 gal/kWh [S21 M]
    min_load_ratio: Quantity,               // 0.30 fraction [S21 M]
    dispatch_mode: 'emergency_only',        // 'emergency_only'|'economic' (REQ-ENG-08)
    permit_non_emergency_tier4: false,      // must be true for 'economic'
    test_hours_per_yr: Quantity,            // 52 h/yr; validation fails > 100 (REQ-ENG-08 AC4)
    // 2026-12-03 (v4 correction): spinning_reserve_fraction is NOT a design field. It is
    // assumptions.genset.spinning_reserve_fraction (optional Quantity, default 0.10 'fraction', source 'user', status V:
    // unsourced; bounds [0, 0.5]; 0 disables). A legacy design.genset value is read only as a fallback when the
    // assumption is absent (index.js resolveSpinningReserve).
  },
  dispatch: {
    islanded_strategy: 'LF',                // 'LF'|'CC' (REQ-ENG-09)
    peak_shaving: true,
    allow_export: true,
    export_cap_kw: null,                    // null = uncapped; 0 = non-export (REQ-ENG-09 AC2)
  },
}
```

### 1.5 Assumptions

The values shown are the REQ defaults. **`src/data/defaults.js` is authoritative** and data-schema-engineer confirms every source there.

```js
{
  schema_version: 'assumptions/1',
  horizon_years: Quantity,            // 25 yr
  discount_rate: Quantity,            // 0.07 fraction, nominal [S18 M]
  tax_rate: Quantity,                 // fraction; default chosen + sourced by economics-finance-analyst (open item)
  escalation: { electricity: Quantity, om: Quantity, fuel: Quantity },   // fraction/yr
  degradation: {
    enabled: true,                    // false ⇒ warning DEGRADATION_OFF (REQ-ENG-06 AC4, REQ-NEG-08)
    pv_per_yr: Quantity,              // 0.005 fraction/yr [S14 H]
    bess_calendar_per_yr: Quantity,   // 0.015 fraction/yr [S38 H]
    bess_cycle_per_fec: Quantity,     // 0.000035 fraction/FEC [S39 M]
    bess_replace_soh: Quantity,       // 0.80 fraction
  },
  pv_density_kwdc_per_m2: Quantity,   // 0.18 kWdc/m2
  capex: {
    pv_roof_usd_per_wdc: Quantity,            // 1.80 [S16 H]/[S54 H]
    pv_carport_adder_usd_per_wdc: Quantity,   // 0.60
    bess_usd_per_kwh: Quantity,               // 550 USD/kWh usable (installed); < 200 ⇒ warning BESS_PACK_PRICE (REQ-NEG-10)
    genset_usd_per_kw: Quantity,              // 700 incl. ATS (source 'new' only)
    controls_fraction: Quantity,              // 0.15 of DER capex
    controls_min_usd: Quantity,               // 150000 (islanding microgrid) [S50 M]
    bess_fire_fraction: Quantity,             // 0.05 of BESS capex when siting = indoor
  },
  om: { pv_usd_per_kwdc_yr: Quantity, bess_fraction_capex_yr: Quantity, genset_usd_per_kw_yr: Quantity, genset_usd_per_kwh: Quantity },
  replacements: { inverter_year: Quantity /*13*/, inverter_usd_per_wac: Quantity /*0.10*/ },
  fuel: { diesel_usd_per_gal: Quantity, natural_gas_usd_per_gal_equiv: Quantity },     // defaults to be sourced (open item)
  itc: {
    begin_construction: null,         // 'YYYY-MM-DD' | null  (null ⇒ no ITC + UI asks; REQ-ECO-03 AC6)
    placed_in_service: null,          // 'YYYY-MM-DD' | null
    pwa: false, domestic_content: false,
    feoc_attested: false,             // default unchecked (REQ-ECO-04 AC1)
  },
  macrs: { bonus_enabled: false },    // REQ-ECO-05
  resilience_value: { enabled: false, usd_per_kwh_unserved: Quantity },   // separate line, excluded from base NPV (REQ-ECO-06 AC3)
  emissions: { diesel_kg_co2_per_gal: Quantity /* 10.2 [S56 H] */ },
  pricing: { markup: Quantity /* 0.15 fraction, source 'user', bounds 0..0.40 (REQ-PRO-02) */ },
}
```

---

## 2. Shared helpers

| File | Owner | Exports |
|---|---|---|
| `src/engine/errors.js` | data-schema-engineer | `EngineError`, `vErr`, `warn` (§0.5) |
| `src/engine/time.js` | dispatch-optimization-engineer | `HOURS_PER_YEAR = 8760`, `buildCalendar({ year }) → Calendar` |

```js
/** @typedef {{ year:number, month:Uint8Array /*1..12*/, day_of_month:Uint8Array /*1..31*/, day_of_year:Uint16Array /*0..364*/,
 *              hour_of_day:Uint8Array /*0..23*/, weekday:Uint8Array /*0=Sun..6=Sat*/, is_weekday:Uint8Array /*0|1*/,
 *              month_start_hour:Int32Array /*length 13; [m-1]..[m] bounds month m*/ }} Calendar */
```

Each module that needs the calendar **receives it as an argument** (`calendar`). It never builds one itself, so tests can pass a fixture.

---

## 3. Engine module signatures

All functions are synchronous and pure. Arrays marked `F64[8760]` are `Float64Array(8760)`, and callers may also pass `number[]` of length 8760. A wrong length throws `EngineError('LENGTH')`.

### 3.1 `src/engine/pv.js` (owner: pv-resource-modeler). REQ-ENG-02

```js
export function pvHourly({ profile, kwdc, dc_ac_ratio, system_loss, inverter_eff, degradation_factor = 1 })
  → { ac_kw: F64[8760], dc_kw: F64[8760], inverter_kwac: number, clipped_kwh: number, annual_ac_kwh: number, source_label: string, warnings: Warning[] }
// dc_kw[h] = profile.dc_kwh_per_kwdc[h] × kwdc × (1 − system_loss)/(1 − profile.system_loss_applied) × degradation_factor
// inverter_kwac = kwdc / dc_ac_ratio;  ac_kw[h] = min(dc_kw[h] × inverter_eff, inverter_kwac)   (pv owner may refine; contract is the I/O)
export function pvDegradationFactor({ year, pv_per_yr }) → number        // 1 − pv_per_yr × (year − 1); year 1-based (REQ-ENG-02 AC3)
```

`PvProfile` (bundled in `src/data/pv/`, or from live PVWatts §9):

```js
{ id: 'fl-tampa-tmy', label: 'Bundled TMY profile, Tampa FL (from PVWatts V8, NSRDB TMY)', source: 'S11',
  lat_deg: 27.95, lon_deg: -82.46, utc_offset_h: -5, time_basis: 'LST hour-beginning',
  tilt_deg: 20, azimuth_deg: 180, system_loss_applied: 0.14, inverter_eff: 0.96,
  dc_kwh_per_kwdc: number[8760],        // DC after system_loss_applied, per kWdc
  ac_kwh_per_kwdc: number[8760] | null }
```

`src/data/pv/index.js` exports `PV_PROFILES` (an array of `{ id, label, lat_deg, lon_deg }`, ≥ 3 entries covering the three sample sites) and `getPvProfile(id) → PvProfile` (throws `EngineError('UNKNOWN_PV_PROFILE')`).

### 3.2 `src/engine/load.js` (owner: load-resilience-analyst). REQ-ENG-01, REQ-ENG-04, REQ-DAT-02

```js
// Superseded (ADR 0004, D2): parseLoadCsv has been removed. The ONE CSV parser is
//   src/engine/ingest/index.js parseIntervalCsv(text, { byte_length, max_gap_fraction, max_gap_hours }) → toSiteLoad(parsed),
// called in STRICT mode (max_gap_fraction 0, max_gap_hours 0) by worker.parseCsvStrict. See §3.13 for the reply shape.
export function resolveCriticalLoad({ site_kw, mode, percent, flat_kw, hourly_kw })
  → { critical_kw: F64[8760], clipped_hours: number, warnings: Warning[] }   // clips critical to site load (REQ-ENG-04 AC3)
export function loadStats(kw) → { annual_kwh, peak_kw, peak_hour, average_kw, min_kw }
```

### 3.3 `src/engine/battery.js` (owner: storage-generation-modeler). REQ-ENG-05, REQ-ENG-06

```js
export function makeBatteryParams({ kwh_usable, kwh_nameplate, kw, rte_ac, soc_min, soc_max, resilience_soc_floor, aux_fraction, soh = 1 })
  → { capacity_kwh /* kwh_usable × soh */, kw, eta_c, eta_d /* both √rte_ac, computed once */, e_min_kwh, e_max_kwh, e_floor_kwh, aux_kw, present: boolean }
export function batteryStep(params, e_kwh, request_kw, { allow_below_floor = false } = {})
  → { e_kwh_next, charge_kw, discharge_kw, loss_kwh }
// request_kw > 0 ⇒ discharge request at the AC bus, < 0 ⇒ charge request (AC). Delivered = min(request, kw, (e − e_lim)·eta_d).
// charge_kw ≥ 0, discharge_kw ≥ 0, never both > 0 (REQ-ENG-05 AC3). e_lim = e_floor_kwh unless allow_below_floor (outage hours) then e_min_kwh.
export function degradeBattery({ soh_prev, fec_year, calendar_per_yr, cycle_per_fec }) → { soh }   // linear per REQ-ENG-06
export function replacementYears({ soh_by_year, replace_soh }) → number[]   // 1-based years where a replacement occurs
```

- **SOC semantics (decided here):** stored energy `e_kwh` lives in `[e_min_kwh, e_max_kwh] = [soc_min × capacity, soc_max × capacity]`, with `capacity = kwh_usable × soh`. `Result.hourly.soc` reports `e_kwh / capacity` (fraction of current usable). Nameplate is used only for aux load, capex sanity and display.
- **Flag for storage-generation-modeler:** if `kwh_usable` already excludes the vendor's reserve, the default `soc_min = 0.10` removes another 10 %. Confirm the default (it may be 0.0 with a note), or label it "operator reserve". See ADR risks.
- `aux_kw` is a constant AC load drawn every hour while the battery is present. The dispatcher adds it to the demand side (energy balance §3.6).

### 3.4 `src/engine/genset.js` (owner: storage-generation-modeler). REQ-ENG-07, REQ-ENG-08

```js
export function makeGensetParams({ rated_kw, tank_gal, fuel, f0_gal_per_h_per_kw, f1_gal_per_kwh, min_load_ratio, dispatch_mode, permit_non_emergency_tier4, spinning_reserve_fraction })
  → { present, rated_kw, p_min_kw /* min_load_ratio × rated */, tank_gal, f0, f1, dispatch_mode, economic_allowed: boolean, ... }
export function fuelRateGalPerH(params, p_kw) → number          // 0 if p_kw = 0, else f0×rated + f1×p
export function gensetStep(params, fuel_gal, request_kw, strategy /* 'LF'|'CC' */)
  → { p_kw, fuel_used_gal, fuel_gal_next, running: boolean, excess_kw }
// p_kw ∈ {0} ∪ [p_min_kw, rated_kw]; LF: p = clamp(request, p_min, rated) when request > 0; CC: p = rated when running.
// excess_kw = p − request (≥ 0) is available to charge the battery or is curtailed. Never uses more fuel than fuel_gal;
// if the tank cannot support p_min for the hour, p_kw = 0 (REQ-ENG-07 AC3, REQ-NEG-05).
export function testSchedule({ calendar, test_hours_per_yr }) → Uint8Array(8760)   // 1 = test hour (default 1 h/week, fixed weekday/hour, documented)
export function gensetWarnings(params) → Warning[]   // PERMIT_AHJ_CONFIRM when economic (REQ-ENG-08 AC3), TEST_HOURS_LIMIT etc.
```

### 3.5 `src/engine/tariff.js` (owner: tariff-incentive-analyst). REQ-ECO-02, REQ-ENG-10

```js
export function validateTariff(tariff) → { ok, errors }
export function buildRateIndex({ tariff, calendar })
  → { period_ids: string[], period_of_hour: Uint8Array(8760) /* index into period_ids */, energy_rate_usd_per_kwh: F64[8760], on_peak_mask: Uint8Array(8760) }
export function computeBill({ tariff, calendar, rate_index, import_kw, export_kw })
  → { months: Array<12 × { month, energy_usd, fixed_usd, facility_demand_kw, facility_demand_usd, on_peak_demand_kw, on_peak_demand_usd, export_credit_usd, total_usd }>,
      total_usd, energy_usd, demand_usd, fixed_usd, export_credit_usd, warnings }
// Demand per billing month on that month's peak (REQ-ECO-02 AC2). No escalation here: finance.js escalates.
```

### 3.6 `src/engine/dispatch.js` (owner: dispatch-optimization-engineer). REQ-ENG-08/09/10

```js
export function findPeakTargets({ calendar, net_load_kw, battery /* params */, rate_index, tariff }) → { target_kw: F64[12] }   // bisection per month
export function gridStep(state, inputs, ctx) → { state_next, flows }      // one grid-connected hour
export function islandedStep(state, { pv_kw, critical_kw }, ctx) → { state_next, flows, served_kw, unserved_kw }   // shared by outage.js
export function runDispatch({ calendar, load_kw, critical_kw, pv_ac_kw, battery /* params|null */, genset /* params|null */,
                              rate_index, tariff, dispatch /* plain {peak_shaving, allow_export, export_cap_kw, islanded_strategy} */,
                              test_hours /* Uint8Array */, e0_kwh /* initial stored energy, default e_max */ })
  → { hourly: { pv_ac_kw, pv_used_kw, bess_charge_kw, bess_discharge_kw, bess_aux_kw, soc, genset_kw, grid_import_kw, grid_export_kw, curtail_kw, net_load_kw } /* each F64[8760] */,
      e_start_kwh: F64[8760],     // stored energy at the START of each hour (feeds outage.js; REQ-ENG-11 AC1)
      fuel_start_gal: F64[8760],  // tank at the START of each hour
      target_kw: F64[12], annual: { pv_kwh, curtailed_kwh, import_kwh, export_kwh, bess_charge_kwh, bess_discharge_kwh, bess_fec, genset_kwh, genset_fuel_gal, genset_hours, test_fuel_gal },
      warnings }
```

**Energy balance, every hour (tolerance 1e-6 kWh, REQ-ENG-09 AC1):**
`pv_ac_kw + bess_discharge_kw + genset_kw + grid_import_kw = load_kw + bess_aux_kw + bess_charge_kw + grid_export_kw + curtail_kw`

`pv_used_kw` is the PV serving load directly (for display only). It is not a separate balance term.

### 3.7 `src/engine/outage.js` (owner: load-resilience-analyst). REQ-ENG-11, REQ-ENG-12

```js
export const MAX_OUTAGE_H = 336;
export function simulateOutages({ pv_ac_kw, critical_kw, e_start_kwh, fuel_start_gal, battery, genset, strategy, duration_h, max_duration_h = MAX_OUTAGE_H })
  → { starts_evaluated: 8760, duration_h, fraction_survived, worst_start_hour, worst_survived_h,
      survival_by_duration: number[max_duration_h],   // [d−1] = P(survive ≥ d h), d = 1..max; monotone non-increasing
      unserved_critical_kwh_mean, unserved_critical_kwh_worst, unserved_critical_hours_mean,   // over all starts, for an outage of duration_h
      fuel_used_gal_mean, fuel_used_gal_max, warnings }
```

- Each start `s` begins at `e_start_kwh[s]` and `fuel_start_gal[s]`, never full (REQ-NEG-04). Hours wrap past `h = 8759` to `0` (A-4).
- It uses `dispatch.islandedStep`, the one shared code path (docs/06 §6.6).
- A start "survives d hours" if `unserved_kw < 1e-9` in each of its first `d` hours.
- `fraction_survived === survival_by_duration[duration_h − 1]` (REQ-ENG-12 AC1).
- The sizing search passes `max_duration_h = duration_h` for speed.
- Warning `ISLAND_NO_GRID_FORMING` (warn) applies when PV > 0 and there is neither battery nor genset (REQ-NEG-01). Served load is then 0.

### 3.8 `src/engine/incentives.js` (owner: tariff-incentive-analyst). REQ-ECO-03, REQ-ECO-04

```js
export const FEOC_STORAGE_THRESHOLDS = Object.freeze({ 2026: 0.55, 2027: 0.60, 2028: 0.65, 2029: 0.70, 2030: 0.75 });  // 2030+ = 0.75
export function itcRate({ tech /* 'solar'|'storage' */, begin_construction, placed_in_service, pwa, domestic_content, feoc_attested, under_1mwac })
  → { rate: number /* fraction */, eligible: boolean, reasons: string[] /* codes */, warnings: Warning[], deadline_banner: boolean }
export function computeItc({ capex_lines, itc /* plain assumptions.itc */, pv_kwac, bess_kw })
  → { solar: { basis_usd, rate, amount_usd, reasons }, storage: { basis_usd, rate, amount_usd, reasons }, total_usd, deadline_banner, warnings }
```

### 3.9 `src/engine/emissions.js` (owner: tariff-incentive-analyst; **new path, not in the roster table**). REQ-ECO-07, REQ-ECO-08

```js
export function computeEmissions({ egrid, subregion, import_kwh_before, import_kwh_after, export_kwh, genset_fuel_gal, diesel_kg_co2_per_gal })
  → Result.emissions (§4)
```

`src/data/egrid2023.json`:

```json
{ "source": "S31", "edition": "eGRID2023", "unit": "lb/MWh",
  "subregions": { "FRCC": { "name": "FRCC All", "total_output_co2e_lb_per_mwh": 784.8, "nonbaseload_co2e_lb_per_mwh": null } } }
```

- The FRCC non-baseload value above is shown as `null` only as a placeholder. The tariff analyst fills in the real eGRID2023 value.
- `nonbaseload_co2e_lb_per_mwh` may be `null`. Then `avoided.available = false` (REQ-ECO-07 AC5).

### 3.10 `src/engine/finance.js` (owner: economics-finance-analyst). REQ-ECO-01, REQ-ECO-05, REQ-ECO-06

```js
export const MACRS_5YR_HY = Object.freeze([0.20, 0.32, 0.192, 0.1152, 0.1152, 0.0576]);
export function buildCapexLines({ design /* plain */, capex /* plain */, sizes: { pv_kwdc, pv_kwac, bess_kwh_usable, bess_kw, genset_new_kw } })
  → CapexLine[]      // fixed order: pv, pv_carport_adder, bess, bess_fire, genset, controls
export function npv(rate, flows /* number[], index 0 = year 0 */) → number
export function irr(flows) → number|null            // bisection; null when no sign change (REQ-ECO-06 AC2)
export function simplePayback(flows) → number|null  // years, fractional; null = never within horizon
export function discountedPayback(rate, flows) → number|null
export function runFinance({ horizon_years, discount_rate, tax_rate, escalation, capex_lines, itc /* computeItc output */, macrs,
                             om, replacements, yearly /* Yearly[] from index.js */, resilience_value, unserved_avoided_kwh_per_yr })
  → Result.finance (§4)
/** @typedef {{ id, label, qty, qty_unit, unit_cost, unit_cost_unit, cost_usd, source, benchmark_year: number|null, itc_tech: 'solar'|'storage'|null }} CapexLine */
```

### 3.11 `src/engine/sizing.js` (owner: dispatch-optimization-engineer). REQ-ENG-13

```js
export function buildCandidateGrid({ site, design, assumptions }) → CandidateDesign[]   // PV 10 steps × BESS 10 × durations {1,2,4} × genset options (~600)
export function runSizing(site, baseDesign, assumptions, { budget_cap_usd = null, onProgress = null } = {})
  → { candidates_evaluated, top: SizingCandidate[/* ≤ 5, NPV desc */], pareto: SizingCandidate[/* NPV vs fraction_survived, survival desc */],
      boundary_warnings: Warning[], best_design: Design | null, warnings }
/** @typedef {{ rank, design: Design, capex_usd, npv_usd, fraction_survived, meets_goal: boolean, on_boundary: { pv: boolean, bess_kwh: boolean } }} SizingCandidate */
// onProgress(done, total) is called synchronously; it must not affect results. No candidate with capex > budget_cap_usd is returned.
```

### 3.12 `src/engine/index.js`: **composition** (owner: **dispatch-optimization-engineer**, new file assigned here)

```js
export const ENGINE_VERSION = '1.0.0';
export function runAnalysis(site, design, assumptions, options = {}) → Result
// options: { include_hourly = true, outage_max_duration_h = 336, fast = false /* sizing: year-1 dispatch only, outage at goal duration only */ }
```

Pipeline, in this fixed order:

1. `validateAll`. On errors, return `{ schema_version: 'result/1', ok: false, errors, warnings: [] }`.
2. Unwrap Quantities, record `provenance[]`, then `buildCalendar`.
3. `resolveCriticalLoad`, then `pvHourly` for year 1.
4. `makeBatteryParams` and `makeGensetParams`, then `testSchedule`, then `buildRateIndex`.
5. Baseline bill: `computeBill(load only)`.
6. Year-1 `runDispatch`, then `computeBill(after)`.
7. `simulateOutages(year-1 state)`.
8. Project years 2..N: degrade PV and the battery (`pvDegradationFactor`, `degradeBattery`, replacement resets SOH to 1), re-run `runDispatch` + `computeBill`, and collect `Yearly`.
9. `buildCapexLines`, then `computeItc`, then `runFinance`.
10. `computeEmissions` (year 1).
11. Assemble the Result. Convert typed arrays to `number[]` and check for no NaN/Infinity (otherwise throw `EngineError('NON_FINITE')`).

User-input problems never throw. An `EngineError` becomes `{ ok:false, errors:[{ code:'ENGINE_<code>', path, message }] }`. Any other exception propagates (it is a bug that tests must catch).

**Performance budget:** a single `runAnalysis` call in Node 22 must take ≤ 500 ms (REQ-DASH-04). A single dispatch year must take ≤ 100 ms (REQ-BLD-04). If 25 dispatch years exceed the budget, the owner may re-dispatch at years {1, 5, 10, 15, 20, 25} and interpolate savings linearly between them. That must be documented in `warnings` as info `YEARLY_INTERPOLATED`, and the result must stay deterministic.

### 3.13 `src/engine/worker.js` and `src/engine/worker-client.js` (owner: dispatch-optimization-engineer). REQ-ENG-13 AC4, REQ-DAT-02, REQ-DASH-04

Worker message protocol. Every message carries `id`, a string chosen by the client.

| Direction | Message |
|---|---|
| → worker | `{ type: 'analyze', id, site, design, assumptions, options }` |
| ← worker | `{ type: 'result', id, result }` |
| → worker | `{ type: 'size', id, site, design, assumptions, options: { budget_cap_usd } }` |
| ← worker | `{ type: 'progress', id, done, total }` (≤ 1 message per 2 % of progress), then `{ type: 'sizing', id, sizing }` |
| → worker | `{ type: 'parse_csv', id, text, byte_length }` |
| ← worker | `{ type: 'csv', id, parsed }` (the `worker.parseCsvStrict` output: `parseIntervalCsv` strict + `toSiteLoad`; `ok, rows, year, data_year, site_kw, critical_kw` as `number[]`, `dropped_feb29, warnings`, or `ok: false, errors` with `row`/`line`; ADR 0004) |
| ← worker | `{ type: 'error', id, error: { code, message } }` (unexpected exception only) |

Client helper used by the frontend. The client is created once per app:

```js
export function createEngineClient({ forceInline = false } = {})
  → { analyze(site, design, assumptions, options?) → Promise<Result>,
      size(site, design, assumptions, { budget_cap_usd, onProgress }) → Promise<Sizing>,
      parseCsv(text, byte_length) → Promise<ParsedCsv>,
      terminate() → void, mode: 'worker' | 'inline' }
// Uses new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); falls back to inline calls when Worker is undefined (jsdom tests) or forceInline.
```

---

## 4. Result schema (`result/1`). Proposals and the dashboard read **only** these fields.

```js
{
  schema_version: 'result/1', ok: true, engine_version: '1.0.0',
  site: { id, name, synthetic, load_tier, egrid_subregion, year },
  design: { /* the Design with every Quantity unwrapped to its number, same shape as §1.4 */ },
  labels: {
    load_tier: 'synthetic',                       // 'L1'|'L2'|'synthetic'
    screening: true,                              // tier ∉ {L1,L2} ⇒ 'screening estimate' banners (REQ-ENG-04 AC1)
    pv_source_label: 'Bundled TMY profile, Tampa FL (…)' | 'PVWatts V8',   // REQ-ENG-02 AC4
    demand_savings_basis: 'upper bound (perfect foresight)',              // REQ-ENG-10 AC3
    survival_caveat_key: 'tmy_deterministic_no_genset_failures',          // copy in src/content/ (REQ-ENG-12 AC2)
  },
  hourly: null | {                                // number[8760] each; null when options.include_hourly = false
    load_kw, critical_kw, pv_ac_kw, pv_used_kw, bess_charge_kw, bess_discharge_kw, bess_aux_kw, soc,
    genset_kw, grid_import_kw, grid_export_kw, curtail_kw, net_load_kw },
  monthly: Array<12 × { month /*1..12*/, load_kwh, pv_kwh, import_kwh, export_kwh, peak_kw_before, peak_kw_after, target_kw,
                        bill_before_usd, bill_after_usd, demand_savings_usd }>,
  annual: { load_kwh, critical_kwh, peak_kw, pv_kwh, pv_clipped_kwh, curtailed_kwh, import_kwh, export_kwh,
            bess_discharge_kwh, bess_fec, genset_kwh, genset_fuel_gal, genset_hours,
            bill_before_usd, bill_after_usd, bill_savings_usd, energy_savings_usd, demand_savings_usd /* upper bound */, export_credit_usd },
  outage: { duration_h, starts_evaluated, fraction_survived, worst_start_hour, worst_survived_h,
            survival_by_duration /* number[336] */, unserved_critical_kwh_mean, unserved_critical_kwh_worst, unserved_critical_hours_mean,
            fuel_used_gal_mean, fuel_used_gal_max,
            goal: { duration_h, min_fraction_survived, pass: boolean } },          // REQ-ENG-12 AC3
  yearly: Array<horizon_years × { year, pv_degradation_factor, bess_soh, bess_replaced: boolean, pv_kwh, bess_fec,
                                  bill_before_usd, bill_after_usd, bill_savings_usd, genset_fuel_gal }>,   // un-escalated year-y dollars at year-1 rates
  emissions: {
    subregion: 'FRCC', egrid_edition: 'eGRID2023', source: 'S31',
    location_based: { method_label: 'Location-based (eGRID total output)', factor_lb_per_mwh, before_kg_co2e, after_kg_co2e },
    avoided: { method_label: 'Estimated avoided (eGRID non-baseload)', available: boolean, factor_lb_per_mwh: number|null, avoided_kg_co2e: number|null },
    onsite_combustion_kg_co2: number,             // genset test + any grid-connected runs (year 1)
    net_reduction_kg_co2e: number|null,           // avoided − onsite; null when avoided unavailable
    market_based_note_key: 'scope2_market_based_not_modelled' },              // REQ-ECO-08
  finance: {
    capex_lines: CapexLine[], capex_total_usd,
    itc: { solar: {…}, storage: {…}, total_usd, deadline_banner: boolean },     // computeItc output minus warnings
    depreciable_basis_usd, macrs_schedule /* number[] */, bonus_enabled,
    cashflows: Array<(horizon_years + 1) × { year /*0..N*/, capex_usd, om_usd, fuel_usd, replacement_usd, bill_savings_usd,
                                              itc_usd, tax_benefit_usd, net_usd, cumulative_usd }>,   // signs: costs negative, benefits positive
    npv_usd, irr: number|null, simple_payback_years: number|null, discounted_payback_years: number|null,
    lcoe_usd_per_kwh: number|null,
    resilience_value: { enabled: boolean, npv_usd: number|null },             // never inside npv_usd (REQ-ECO-06 AC3)
  },
  sizing: null,                                   // runAnalysis never fills it; the UI attaches runSizing output separately
  warnings: Warning[],
  provenance: Array<{ key /* e.g. 'assumptions.discount_rate' */, label, value, unit, source }>,   // every assumption used (REQ-ENG-15 AC2), fixed order = defaults.js order
}
```

Display rules:

- `irr: null` → "n/a".
- `simple_payback_years: null` → "never within horizon".
- `avoided.available: false` → "not available". It is never replaced by the average factor (REQ-ECO-07 AC5).

---

## 5. Data files

### 5.1 Defaults: `src/data/defaults.js` (owner: data-schema-engineer)

```js
export const DEFAULTS;                         // frozen nested object of Quantities mirroring §1.4/§1.5 (REQ-ENG-15 AC1 test target)
export function makeDefaultDesign() → Design   // deep copy; sizes 0, genset source 'none'
export function makeDefaultAssumptions() → Assumptions   // deep copy; ITC dates null, FEOC false
export function mergeAssumptions(base, overrides) → Assumptions   // deep merge; overrides replace whole Quantities
```

### 5.2 Sample sites: `src/data/sample-site/` (owner: data-schema-engineer). REQ-DAT-03

There are three built-in synthetic sites:

| id | Basis | Generation |
|---|---|---|
| `bayview-clinic` | docs/artifacts CSV, tariff and site notes (FRCC, Tampa) | The CSV is converted once into `bayview-clinic.js` (`number[8760]` literals). The generator script and source are cited in the header. |
| `harbor-school` | K-12 school load shape (weekday daytime, summer dip) | Generated deterministically in `generate.js` with mulberry32 and seed **101** |
| `riverside-water` | Water-treatment plant (flat 24/7 base + pumping peaks) | `generate.js`, mulberry32, seed **202** |

```js
// src/data/sample-site/index.js
export const SAMPLE_SITES = [{ id, label, description, building_type, synthetic: true }];   // exactly 3, fixed order as above
export function loadSampleSite(id) → { site: Site, design: Design, assumptions: Assumptions }   // full, valid; throws EngineError('UNKNOWN_SAMPLE')
```

- Each site's `name` ends in " (synthetic sample)".
- `site.synthetic = true` and `load.tier = 'synthetic'`.
- No personal data.
- The tariff is the illustrative sample (it may be reused across sites, and stays labelled illustrative).
- Golden Result hashes live in QA's tests (`tests/golden/`), not in the data files.

### 5.3 PV profiles: `src/data/pv/` (owner: pv-resource-modeler)

- The `PvProfile` shape is in §3.1.
- There is one bundled profile per sample-site location. Each file header and the `label` state the origin (OI-4).
- The bundle size budget is ≤ 150 kB raw per profile. Store 4 significant digits.

### 5.4 Resources: `src/data/resources.js` (owner: frontend-engineer). REQ-RES-01

```js
export const LIBRARIES = [ { name: 'react', version: '18.3.1', kind: 'runtime' /* 'runtime'|'dev'|'platform' */, purpose: 'UI library', docs_url: 'https://18.react.dev/' }, … ];
export const DATA_SOURCES = [ { id: 'S11', name: 'PVWatts V8 API (NREL/NLR)', status: 'H', url: 'https://developer.nlr.gov/docs/solar/pvwatts/v8/', used_for: 'Hourly PV profiles' }, … ];
export const STANDARDS = [ { id: 'S##' | null, name: 'IEEE 1547-2018', status: 'H'|'M'|'V', url: 'https://…', used_for: '…' }, … ];
export const PROJECT_LINKS = [
  { label: 'Project repository', url: 'https://github.com/powermath801722/MicrogridTeam' },
  { label: 'Course guide', url: 'https://claude.ai/artifact/NTCut33EUofio3qY7ZNCXQ' } ];
export const PRIVACY_NOTE;   // string (REQ-SEC-04 AC4)
```

- The test rule: every key in `package.json` `dependencies` ∪ `devDependencies` appears in `LIBRARIES` by `name`, with an `https` `docs_url` (REQ-RES-01 AC1).
- Versions come from ADR 0001's table.
- No duplicate URLs across all four lists (REQ-RES-01 AC5).

---

## 6. UI modules and import paths

| Import (from `src/App.jsx` or pages) | File | Owner | Props / exports |
|---|---|---|---|
| `import Dashboard from './charts/Dashboard.jsx'` | `src/charts/Dashboard.jsx` | charts-dashboard-engineer | `<Dashboard result={Result} sizing={Sizing|null} />`. It renders headline cards, banners, warnings, the 6 charts with table toggles, and top-5/Pareto. It doesn't fetch, doesn't call the engine, and doesn't route. |
| `import Proposal from './proposal/Proposal.jsx'` | `src/proposal/Proposal.jsx` | proposal-export-engineer | `<Proposal result={Result} assumptions={Assumptions} branding={Branding} />`. It imports `./print.css` itself, and its print button calls `window.print()`. |
| `import { buildProposalCopy } from './proposal/copy.js'` | `src/proposal/copy.js` | proposal-copywriter | §7 |
| `import { priceLines, roundHalfUp } from './proposal/pricing.js'` | `src/proposal/pricing.js` | proposal-export-engineer | `priceLines(capex_lines, markup /*fraction*/) → { lines:[{ id, label, source, cost_usd, price_usd, price_display_usd }], total_display_usd, markup }`. `roundHalfUp(x, step)`. Rules per REQ-PRO-02/03. |
| `import { formatUsd, formatPct, formatYears, formatTonnes, formatKw, formatKwh, resolveResultKey } from './proposal/format.js'` | `src/proposal/format.js` | proposal-export-engineer | The display formatting shared by copy, proposal and charts. Deterministic: it uses `en-US` grouping hand-rolled, with no `Intl`. `resolveResultKey(result, 'finance.npv_usd') → value`. |
| `import { createEngineClient } from './engine/worker-client.js'` | §3.13 | dispatch-optimization-engineer | |
| `import { loadSampleSite, SAMPLE_SITES } from './data/sample-site/index.js'` | §5.2 | data-schema-engineer | |

Pages (`src/pages/`, owner frontend-engineer) and routes:

| Route | Page component |
|---|---|
| `/` | `Home.jsx` (choose a sample, ≤ 3 clicks to results) |
| `/study` | `Study.jsx` (questionnaire + CSV upload) |
| `/results` | `Results.jsx` (wraps `Dashboard`) |
| `/proposal` | `ProposalPage.jsx` (branding form + `Proposal`) |
| `/ask` | `Ask.jsx` |
| `/resources` | `Resources.jsx` |
| `*` | `NotFound.jsx` |

- The header or footer links `/resources` on every page.
- `Branding = { company_name, logo_data_url: string|null /* ≤ 1 MB, local only */, accent_color: '#rrggbb', prepared_for, date_iso: 'YYYY-MM-DD' }`. The UI may take the date from the user's clock. That is outside the engine, so it is allowed.
- The Q&A page is not linked from the proposal flow, and no Q&A output is passed to any engine or proposal component (REQ-ASK-01 AC3).
- Styles are global CSS files in `src/styles/` (ux-designer), imported once by `main.jsx`. Components use `className`, not `<style>` elements (CSP).
- React inline `style={{}}` props are set through the CSSOM and allowed by the CSP, but prefer classes.
- **Never use `dangerouslySetInnerHTML`** (REQ-SEC-03 AC3).

---

## 7. Proposal copy interface (owner: proposal-copywriter, `src/proposal/copy.js`). REQ-PRO-01, REQ-PRO-04, REQ-ECO-08

```js
export const SECTION_IDS = ['cover', 'executive_summary', 'site_and_load', 'recommended_system', 'resilience', 'economics',
  'incentives', 'emissions', 'codes_and_standards', 'bess_fire_safety', 'assumptions_and_sources', 'next_steps'];
export const DISCLAIMER;        // exact REQ-PRO-04 string
export function buildProposalCopy(result, assumptions)
  → { disclaimer: string,
      sections: Array<{ id /* SECTION_IDS order; sections may be omitted only if not applicable, e.g. bess_fire_safety when outdoor */,
                        heading: string,
                        paragraphs: string[],          // prose WITHOUT engine numbers (plain text, no HTML/markdown)
                        claims: Array<{ text: string,  // the only place numbers appear; already formatted via format.js
                                        resultKey: string,   // dotted Result path, e.g. 'outage.fraction_survived'
                                        dataTier: 'L1'|'L2'|'synthetic',   // = result.labels.load_tier
                                        caveat: string|null }> }> }
```

Rules:

- It is pure and deterministic, with no LLM and no network.
- Every number in `claims[].text` equals `format*(resolveResultKey(result, resultKey))` (REQ-PRO-01 AC1, REQ-PRO-04 AC3).
- Banned phrases never appear (REQ-ECO-08, REQ-PRO-04 AC2).
- `caveat` is mandatory for:
  - survival claims (TMY/no-genset-failure caveat);
  - demand savings ('upper bound');
  - ITC claims ('confirm with a qualified tax advisor' and, for solar, the 2027-12-31 deadline);
  - avoided emissions (non-baseload method).
- The proposal renders `paragraphs` and `claims` as React text nodes.

---

## 8. Q&A function: `POST /api/ask` (owner: backend-citation-engineer, `netlify/functions/ask.mjs`). REQ-ASK-01..04

- **Path:** `export const config = { path: '/api/ask' }`. The app calls **`/api/ask`** (same origin). `/.netlify/functions/ask` is not used.
- **Module shape** (netlify-functions skill):

```js
export async function handle(req /* Request */, { env, fetchImpl, index }) → Response   // testable; tests inject a fixture index + mocked fetch
let cached;   // lazy, literal-path dynamic import: esbuild still bundles it, and importing `handle` in tests needs no built index
export default async (req, context) =>
  handle(req, { env: process.env, fetchImpl: fetch, index: (cached ??= (await import('../../server-data/docs-index.mjs')).default) });
export const config = { path: '/api/ask', rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
```

The rate-limit numbers are proposals. Backend records the final ones in docs/security.md (A-5).

- **Request:**
  - `POST`, `Content-Type: application/json`, body ≤ 4096 bytes.
  - Body: `{ "question": "string, 1..500 chars after trim" }`.
  - Optional header `X-Access-Code: <code>`, checked against `ACCESS_CODE` when that env var is set.
- **Success `200`:**

```json
{ "refused": false,
  "answer": "plain text",
  "citations": [ { "file": "docs/04-battery-storage.md", "heading": "4.2 Round-trip efficiency", "quote": "verbatim text",
                   "sources": [ { "id": "S38", "status": "H" } ] } ] }
```

- **Refusal `200`:** `{ "refused": true, "answer": "I can't answer that from the project documents.", "citations": [], "topics": ["Microgrid architectures", "…"] }` (REQ-ASK-03).
- **Errors**, each `{ "error": { "code", "message" } }`:

| Status | Codes |
|---|---|
| 400 | `BAD_JSON`, `QUESTION_REQUIRED`, `QUESTION_TOO_LONG` |
| 401 | `UNAUTHORIZED` |
| 405 | `METHOD_NOT_ALLOWED` (with `Allow: POST`) |
| 413 | `BODY_TOO_LARGE` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` |
| 429 | `RATE_LIMITED` |
| 502 | `UPSTREAM_ERROR` |
| 503 | `NOT_CONFIGURED` ("Q&A not configured"; no outbound fetch; REQ-ASK-04 AC4) |
| 504 | `UPSTREAM_TIMEOUT` (≤ 20 s abort) |

- **Every response** has `Content-Type: application/json; charset=utf-8` and `Cache-Control: no-store`.
- **Docs index** (`app/scripts/build-docs-index.mjs` writes `app/server-data/docs-index.mjs`):
  - Read `../docs/*.md`. The Netlify build has the full repo checkout, so `../docs` exists at build time.
  - Format: `export default { version: 1, sentinel: 'MGFS_SERVER_INDEX_SENTINEL_7f3a', built_from: 'docs/*.md', chunks: [{ id, file, heading, text, source_ids: ['S38', …] }] }`.
  - It is a plain ESM module, so esbuild bundles it into the function with no `included_files` and no JSON import attributes.
  - **It is never imported from `src/`** (REQ-SEC-01 AC3). The secret scan greps `dist/` for the sentinel.
- The UI (`src/pages/Ask.jsx`) calls `fetch('/api/ask', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })` and renders every field as text.

---

## 9. PVWatts function: `POST /api/pvwatts` (owner: pv-resource-modeler, `netlify/functions/pvwatts.mjs`). REQ-ENG-03

- **Opt-in, off by default.** The UI calls it only after the consent control is ticked. The consent text lists exactly what leaves the browser: `lat, lon, system size, tilt, azimuth, losses`.
  - Without consent, there is **no request** (REQ-ENG-03 AC1). The client module is never imported by the engine.
- **Config:** `export const config = { path: '/api/pvwatts', rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } }`.
- **Module shape:** same as §8. `handle(req, { env, fetchImpl })` reads `NREL_API_KEY` from `env` inside the handler only.
- **Request:** `POST` JSON ≤ 2048 bytes:

```json
{ "lat_deg": 27.95, "lon_deg": -82.46, "tilt_deg": 20, "azimuth_deg": 180, "losses_fraction": 0.14,
  "array_type": 1, "module_type": 0, "dc_ac_ratio": 1.2, "inverter_eff": 0.96 }
```

- The function requests PVWatts V8 with `system_capacity=1` and `timeframe=hourly` [S11 H], converting `losses_fraction` to percent for the upstream API. Upstream W → kWh/kWdc is `÷ 1000`.
- **Success `200`:** `{ "ok": true, "profile": PvProfile }`, with `id: 'pvwatts-v8'`, `label: 'PVWatts V8'`, `source: 'S11'`, 8,760 values each, and `utc_offset_h` from the upstream `station_info.tz`.
- **Errors:** the same error shape and codes as §8 (`NOT_CONFIGURED` 503 when the key is missing, `UPSTREAM_ERROR`, `UPSTREAM_TIMEOUT` with a 10 s abort, `RATE_LIMITED`, plus `BAD_UPSTREAM_SHAPE` 502 when not 8,760 values).
- **Client:** `src/data/pv/pvwatts-client.js` (pv-resource-modeler) exports:

```js
fetchLiveProfile(params, { fetchImpl = fetch }) → Promise<{ ok: true, profile } | { ok: false, code, message }>
```

  - It never throws.
  - On `ok:false` the UI keeps `site.pv.profile = null` (bundled profile) and the engine emits warning `PV_LIVE_FALLBACK` when the Site requests it via `site.pv.live_requested = true`.
  - The study always completes (REQ-ENG-03 AC3).

---

## 10. Ownership additions this ADR makes (for meta-agent to add to `scripts/team/spec.py`)

| Path | Owner | Why |
|---|---|---|
| `app/src/engine/index.js` | dispatch-optimization-engineer | `runAnalysis` composition |
| `app/src/engine/time.js` | dispatch-optimization-engineer | Calendar shared by tariff, genset, dispatch |
| `app/src/engine/worker-client.js` | dispatch-optimization-engineer | Worker client for the UI |
| `app/src/engine/errors.js` | data-schema-engineer | Error convention §0.5 |
| `app/src/engine/emissions.js` | tariff-incentive-analyst | Named in REQ-ECO-07, missing from the roster |
| `app/src/proposal/format.js`, `pricing.js`, `print.css`, `Proposal.jsx` | proposal-export-engineer | Covered by `app/src/proposal/`, listed for clarity |
| `app/src/data/pv/pvwatts-client.js` | pv-resource-modeler | Covered by `app/src/data/pv/` |
| `app/src/data/resources.js` | frontend-engineer | Named in REQ-RES-01, not in the roster |
| `app/src/main.jsx` | frontend-engineer | Entry; placeholder created by systems-architect |
| `app/vite.config.js`, `app/vitest.config.js`, `app/vitest.setup.dom.js`, `app/.gitignore` | systems-architect (security-privacy-engineer reviews `vite.config.js`) | Build/test config |
