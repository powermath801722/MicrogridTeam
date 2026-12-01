# Microgrid Feasibility Studio: research corpus (Step 12A)

This folder is the shared evidence base for the MicrogridTeam software agents. Every engineering default, rule and validation check in the app should trace to a section here and a source in [`sources.md`](sources.md).

**Read-only inputs for agents:** `docs/*.md` and `docs/sources.md`. Agents cite `[S##]` with H/M/V status. Agents **never edit `sources.md`**; they report new sources in their output.

## Index

| # | File | What it covers | Primary consumers |
|---|---|---|---|
| 01 | [01-microgrid-architectures.md](01-microgrid-architectures.md) | Definitions, AC/DC coupling, grid-forming vs grid-following, islanding, IEEE 2030.7/8, topologies T1–T5 | Architect, modeler, codes |
| 02 | [02-solar-resource-and-pv-modeling.md](02-solar-resource-and-pv-modeling.md) | NSRDB, PVWatts V8 inputs/defaults, yields, degradation, TMY limits | Modeler, backend, QA |
| 03 | [03-load-profiles-and-resilience.md](03-load-profiles-and-resilience.md) | Load data tiers, critical load, SAIDI/SAIFI, 8,760-start outage sim, ICE value of lost load, genset reliability | PM, modeler, data |
| 04 | [04-battery-storage.md](04-battery-storage.md) | LFP vs NMC, 2025 prices, RTE/DoD, degradation and augmentation, UL 9540/9540A 6th ed., NFPA 855-2026 | Modeler, economics, codes |
| 05 | [05-generators-and-other-ders.md](05-generators-and-other-ders.md) | Fuel curves, minimum load, NSPS IIII 100 h/yr limit, NFPA 110, other DERs | Modeler, codes |
| 06 | [06-sizing-and-dispatch-methods.md](06-sizing-and-dispatch-methods.md) | Rule-based vs MILP, LF vs CC, peak-shaving target, outage sim, sizing search, validation checks | Modeler, optimization, QA |
| 07 | [07-economics-finance-and-incentives.md](07-economics-finance-and-incentives.md) | Capex/O&M, NPV/IRR/LCOE, MACRS, **48E ITC after OBBBA + FEOC**, tariffs, net billing | Economics, tariff, red team |
| 08 | [08-interconnection-codes-and-permitting.md](08-interconnection-codes-and-permitting.md) | IEEE 1547-2018/1547.1, UL 1741 SB, NEC 2026, FERC 2222, interconnection process | Codes, architect |
| 09 | [09-emissions-accounting.md](09-emissions-accounting.md) | eGRID2023 average vs non-baseload, Cambium marginal, genset combustion, claim rules | Modeler, copywriter, red team |
| 10 | [10-software-architecture.md](10-software-architecture.md) | Stack, schemas, citation-verified Q&A, prompt-injection hardening, verification gates, Netlify | Architect, all engineers, security |
| — | [sources.md](sources.md) | Master bibliography S01–S56 with H/M/V status | Everyone (read-only) |
| — | [artifacts/](artifacts/) | Sample site: synthetic 8,760 load CSV, tariff, site notes, the manual spreadsheet process the app replaces | PM, QA, data |

## Synthesis matrix: what each topic forces the software to do

| Topic → | Engine | Economics | Proposal | Q&A | Tests | Security |
|---|---|---|---|---|---|---|
| 01 Architecture | Topology validity rules (no PV islanding without a GFM source) | Controller/switchgear cost line | "Transition type", "studies still required" | — | Topology rule tests | — |
| 02 PV | Hourly PV series, DST/time-zone alignment, clipping | Degradation 0.5 %/yr | Data-source label (PVWatts vs fallback) | — | PVWatts parse golden; yield plausibility | NREL key server-side |
| 03 Load / resilience | Critical-load islanding, 8,760-start outage sim | Optional resilience value (separate) | Load-data tier banner; survival curve | — | Survival monotonicity | CSV may contain site data: no upload to server in v1 |
| 04 BESS | RTE split, SOC bounds, degradation, no simultaneous charge/discharge | Augmentation/replacement | Fire-safety listing + siting | — | RTE, SOC, energy-balance tests | — |
| 05 Genset | Fuel curve, minimum load, fuel inventory, emergency-only default | Fuel cost | NFPA 110 Class, permit note | — | Fuel-curve monotonicity | — |
| 06 Dispatch | LF/CC, peak-shaving target, grid search | — | "Upper bound" label on demand savings | — | Property tests | — |
| 07 Economics | — | NPV/IRR/LCOE, MACRS, **date-gated ITC**, FEOC | Incentive deadlines; "not tax advice" | — | ITC gating, NPV vs hand calc | — |
| 08 Codes | Export cap | Interconnection cost/time | Codes & standards section | — | Certification-field schema | — |
| 09 Emissions | eGRID lookup, genset CO₂ | — | Both methods labelled; banned claims | — | Unit-conversion tests | — |
| 10 Architecture | Deterministic, worker-based | — | Renders engine results only | Verified citations | CI gates | Key isolation, CSP, injection hardening |

## Cross-topic trade-off matrices

### T-1. Battery size vs economics vs resilience

| BESS sizing choice | Demand savings | Resilience (survival %) | Capex | Degradation | Resolution rule |
|---|---|---|---|---|---|
| Small (1 h, sized to the peak-shave need) | High per $ | Low | Low | Higher cycling per kWh | Choose when resilience isn't a requirement |
| Medium (2–4 h) | Medium-high | Medium | Medium | Moderate | Typical C&I sweet spot |
| Large (sized to a 72 h critical load) | Diminishing | High | High | Low per-kWh stress | Only with a resilience value or a mandate |
| Any size **with a resilience SOC floor** | Reduced (reserved energy can't shave) | Higher at outage start | Same | Lower | Report lost savings vs survival gain explicitly |

### T-2. PV size vs export rules vs ITC timing

| Situation | Effect | Studio behavior |
|---|---|---|
| Net billing / low export value | Oversized PV exports cheaply | Optimizer favors PV ≈ daytime self-consumption + BESS |
| Export cap (non-export interconnection) | Curtailment | Engine curtails; reports curtailed kWh |
| Solar can't be placed in service by Dec 31, 2027 (and BOC was not established by Jul 4, 2026) | No solar ITC | NPV computed without it; storage ITC still applies [S26, S28] |

### T-3. Diesel genset vs PV+BESS for long outages

| Criterion | Diesel only | PV + BESS | PV + BESS + diesel |
|---|---|---|---|
| 7-day outage survival | Limited by fuel and fail-to-run [S36] | Limited by weather and storage | Highest [S37] |
| Daily economics | None (emergency-only permits [S35]) | Bill savings | Bill savings |
| Emissions | Highest during outages | Lowest | Low |
| Precedence check | Life-safety loads may *require* a genset under NFPA 110 / the AHJ | | |

### Conflict precedence (used by the orchestrator)

1. **Life safety and code compliance** (NFPA 855/110, NEC, IEEE 1547 anti-islanding)
2. **Correctness of the engineering math** (energy balance, physics limits)
3. **Financial and tax accuracy** (ITC eligibility, no inflated savings)
4. **Security and privacy** (no keys or site data leaked)
5. **Usability**
6. **Schedule**

A lower tier overrides a higher one only by an explicit human decision, which the orchestrator records.

## Top 12 failure modes the app must prevent (cross-cutting)

1. Islanded PV output with no grid-forming source (01)
2. Peak-shaving or outage results from monthly-bill "flat" load (02, 03)
3. Time-zone / DST misalignment of PV and load (02)
4. Outage simulation starting at 100 % SOC (03, 06)
5. Unlimited genset fuel or below-minimum-load operation (05)
6. Emergency-permitted genset dispatched for economics (05)
7. Nameplate vs usable kWh; RTE double-counting (04)
8. No degradation or replacements over 25 years (04, 07)
9. Solar ITC applied after the OBBBA deadlines, or without FEOC (07)
10. Pack $/kWh used as installed cost (04, 07)
11. Average emission factors presented as avoided emissions; "carbon neutral" claims (09)
12. Hallucinated or unverifiable Q&A citations; API keys in the bundle (10)

## How to add your own documents

Put real site files in `docs/artifacts/`: interval-data CSV, utility bills (remove the account numbers), tariff sheets, one-line diagram photos and quotes. Remove personal data first. Then ask the team to analyze them. Agent-specific references go in `knowledge/<agent>/` (created in Step 12B).
