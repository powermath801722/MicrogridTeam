# 05. Dispatchable generation and other DERs

**Feeds:** energy-systems modeler, codes reviewer, economics analyst.

## 5.1 Generator fuel model

The standard linear fuel curve (as in HOMER [S21, M]) is:

```
F(t) = F0 · Y_gen + F1 · P_gen(t)      [fuel units per hour]
```

Here `Y_gen` is rated kW (counted whenever the genset runs), `P_gen` is output kW, `F0` is the no-load intercept and `F1` is the slope.

| Parameter | Diesel default | Natural gas default | Source |
|---|---|---|---|
| F0 (intercept) | 0.0066 gal/h per kW rated (≈0.025 L/h/kW) | 0.0090 therm-equiv/h/kW | M, fitted to typical manufacturer curves; user-overridable |
| F1 (slope) | 0.068 gal/kWh (≈0.26 L/kWh) | 0.090 therm/kWh | M |
| Full-load efficiency check | ≈14–15 kWh/gal at 100 % load | | Plausibility band for QA |
| Minimum load ratio | **30 %** of rated | 30–50 % | Below ~30 %, diesel **wet stacking** (unburned fuel/carbon buildup) occurs. Manufacturers recommend periodic loaded runs [S21, M] |
| CO₂ factor | ≈10.2 kg CO₂/gal diesel | ≈5.3 kg CO₂/therm | [S56, H] |

The QA golden test checks that, at 25 %, 50 %, 75 % and 100 % load, fuel per kWh decreases monotonically and that full-load kWh/gal falls in 12–16.

## 5.2 Regulatory run-hour limits

- Stationary **emergency** compression-ignition engines under NSPS Subpart IIII may run without limit during emergencies. They're limited to **100 h/yr** for maintenance, testing and certain demand-response uses, of which **≤50 h/yr** may be non-emergency [S35, H].
- **Consequence:** a diesel genset permitted as *emergency* **cannot be dispatched for peak shaving or economics** in the Studio. The engine enforces `genset.dispatch_mode = "emergency_only"` by default. Economic dispatch requires a "non-emergency/prime-rated, Tier 4 permitted" flag, and the codes reviewer must confirm that flag before it appears in a proposal.
- **NFPA 110** sets levels and classes for emergency and standby power systems (Class = minimum run hours on stored fuel) [S51, M]. Proposal fuel-tank sizing must meet the chosen Class.

## 5.3 Reliability

Fail-to-start and fail-to-run rates of emergency gensets are material for multi-day outages [S36, H]. PV + BESS combined with networked gensets improves survival and can lower lifecycle cost relative to diesel-only backup [S37, H]. See 03 §3.5.

## 5.4 Other DERs (v2 scope)

| DER | Modelling need | v1? |
|---|---|---|
| Wind (small) | Hourly wind speed + power curve | No |
| CHP | Thermal load coupling, heat-rate curve | No |
| Fuel cells | Efficiency curve. Under OBBBA, fuel cells beginning construction after 2025 get a 30 % 48E ITC without regard to emissions [S26, H] | No |
| EV charging / V2G | Managed charging loads; bidirectional only with GFM-capable chargers | No (load only) |
| Demand response | Curtailable load blocks | No |

## 5.5 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Genset dispatched below minimum load | Model shows fuel savings that wet-stack the engine | Hard constraint: P_gen ∈ {0} ∪ [min_ratio·Y, Y] |
| Emergency-permitted genset used for peak shaving | Permit violation | Default `emergency_only`; red-team check |
| Fuel tank not sized for the design outage | Overstated survival | Fuel inventory tracked hour by hour in the outage sim |
| Ignoring spinning reserve when PV is high | Islanded instability | Islanded rule: genset or BESS headroom ≥ X % of load (default 10 %) |
