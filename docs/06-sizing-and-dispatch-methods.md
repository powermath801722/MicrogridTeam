# 06. Sizing and dispatch methods

**Feeds:** energy-systems modeler, optimization engineer, QA, systems architect.

## 6.1 Method comparison

| Method | How it works | Pros | Cons | Studio role |
|---|---|---|---|---|
| **Rule-based simulation + grid search** | Simulate 8,760 h with fixed dispatch rules for each candidate (PV kW, BESS kWh/kW, genset kW); rank by NPV subject to constraints | Transparent, deterministic, runs in the browser, easy to golden-test | Not globally optimal; search grid resolution limits accuracy | **v1 engine** |
| **Load following (LF)** | Genset produces only enough to meet net load; renewables/BESS charge from surplus only [S21] | Fuel-efficient with lots of renewables | Can cycle the genset more | v1 islanded rule |
| **Cycle charging (CC)** | Genset, when running, runs at full output and charges the battery with the surplus [S21] | Fewer genset starts; better at low renewable fraction | More fuel at high renewable fraction | v1 option |
| **MILP optimization** (REopt) | Co-optimizes sizes and hourly dispatch under the tariff, incentives and outage constraints [S19, S20] | Near-optimal; handles demand charges and TOU rigorously | Needs a solver (server-side), slower, harder to explain | **Reference for validation**; v2 optional server call |
| **Stochastic / Monte Carlo** | Random outages, genset failures, weather years | Captures risk | Compute-heavy | v2 |

## 6.2 v1 grid-connected dispatch (per hour *t*, priority order)

1. PV serves load.
2. Surplus PV charges the BESS (up to P_max, SOC_max).
3. Remaining surplus is exported (if the tariff allows, valued at the export rate) or curtailed.
4. A deficit is met by BESS discharge **if** (a) it's a TOU peak/part-peak period and SOC > SOC_reserve, or (b) the net load exceeds the **monthly peak-shaving target** *T_m*.
5. The remainder is imported from the grid.

**Peak-shaving target.** *T_m* is found per month by bisection: the lowest threshold the BESS can hold across that month's days, given its energy and power, while respecting the end-of-day SOC recovery. This is the standard "perfect foresight within the month" heuristic. It's optimistic, so the result is labelled as an **upper bound on demand savings**, and v2 adds a forecast-error haircut (default 10–20 % of shaved kW, M).

## 6.3 v1 islanded dispatch (outage simulation)

For an outage starting at hour *s* with duration *D*:
- Initial SOC = the SOC from the grid-connected simulation at hour *s*.
- Each hour, serve the **critical load** in this order: PV → BESS → genset (LF or CC, respecting minimum load and the fuel inventory).
- Survival = 100 % of critical load served in every hour of [s, s+D).
- Outputs: the survival fraction over all *s*, the survival-vs-duration curve, the worst start hour, and fuel used.

This mirrors REopt's 8,760-start outage simulator [S19, H].

## 6.4 Sizing search (v1)

- **Search space (default):** PV 0–(roof/land limit) kW in 10 steps; BESS energy 0–4× average daily critical kWh in 10 steps; durations {1, 2, 4} h; genset {existing, none, sized to critical peak × 1.25}.
- **Constraints:** resilience target (e.g., survive 72 h at ≥ 90 % of start hours); PV ≤ available area × 0.18 kW/m² (M); optional budget cap.
- **Objective:** maximize the after-tax NPV of savings. Report the top 5 plus the Pareto set (NPV vs survival %).
- **Performance budget:** ≤ 3 s in the browser for ~600 candidates. Use Web Workers; the 8,760 loop runs on typed arrays.

## 6.5 Validation strategy (the engine must earn trust)

| Check | Reference | Tolerance |
|---|---|---|
| Energy balance every hour | load = PV_used + BESS_dis + gen + import − (charge + export + curtail) | 1e-6 kWh |
| SOC bounds | SOC_min ≤ SOC ≤ SOC_max | exact |
| PV annual energy vs PVWatts for the same inputs | [S11] | ±1 % (it is the same series) |
| Battery RTE | charge X, discharge X·η_rt | 1e-9 |
| Hand-calculated 3-day micro-scenario | spreadsheet in docs/artifacts | exact to the cent/kWh |
| Demand-charge savings vs REopt for a sample site | REopt run (v2) | ±15 % (heuristic vs MILP) |
| Survival % monotone non-increasing in outage duration | property test | exact |
| More BESS never reduces survival (with fixed dispatch rules) | property test | exact |

## 6.6 Failure modes

| Failure mode | Control |
|---|---|
| Perfect-foresight peak shaving presented as guaranteed | Label as upper bound; v2 haircut |
| Grid search too coarse → "optimum" at the edge of the search space | Warn when the best candidate sits on a search boundary; offer refinement |
| Different dispatch in sizing vs outage sim | One engine, shared code path, golden tests |
| Silent NaN propagation from bad CSV values | Schema validation, then a hard failure with a row number |
