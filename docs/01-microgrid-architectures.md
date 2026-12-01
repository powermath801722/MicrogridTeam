# 01. Microgrid definitions, architectures and controls

**Feeds:** systems architect, energy-systems modeler, codes reviewer. **Status key:** see `sources.md`.

## 1.1 Definition and scope

A microgrid is "a group of interconnected loads and distributed energy resources within clearly defined electrical boundaries that acts as a single controllable entity with respect to the grid," able to **connect and disconnect** so it can run grid-connected or islanded [S01, M]. The concept traces to the CERTS microgrid (peer-to-peer, plug-and-play DER with droop control) [S41, H] and to the European framing of microgrids as low-voltage cells under coordinated control [S42, H].

**In scope for the Studio:** behind-the-meter (BTM) single-site and small campus microgrids from about 50 kW to 10 MW peak load. Typical sites: commercial buildings, schools, clinics, water and wastewater plants, fire stations and community resilience hubs.

**Out of scope for v1:** utility distribution microgrids, multi-owner networked microgrids, and off-grid island systems with no utility tie. The engine still supports off-grid as a special case, with the grid import limit set to 0.

## 1.2 Architecture choices (comparison)

| Dimension | Option A | Option B | Consequence for sizing software |
|---|---|---|---|
| Coupling | **AC-coupled**: PV inverter and battery inverter on the AC bus | **DC-coupled**: PV and battery share one hybrid inverter's DC bus | DC coupling avoids one conversion when charging from PV (≈2–4 pp higher round-trip efficiency on solar-charged energy) and can capture PV clipping. AC coupling is simpler to retrofit. The engine should model inverter limits separately for each case [S11, S13]. |
| Inverter control | **Grid-following (GFL)**: current source that follows grid voltage and frequency | **Grid-forming (GFM)**: voltage source that sets voltage and frequency | Islanding needs at least one grid-forming source: a GFM battery inverter or a synchronous generator. A PV-only (GFL) system **cannot island**. This is a hard validity rule in the engine. |
| Islanding transition | Break-before-make (brief outage, typically seconds) | Seamless/closed transition (UPS-like) | Seamless transfer needs GFM capability and protection coordination. Proposal claims must state which one is assumed. |
| Black start | From battery (GFM) | From generator | If the battery is depleted at outage start, only a generator can black-start. The outage simulation must start from realistic state of charge, not 100 %. |
| Control hierarchy | Primary (droop, ms) → secondary (frequency/voltage restoration, s) → tertiary (economic dispatch, min–h) | | The Studio simulates **tertiary dispatch at hourly resolution**. Primary and secondary dynamics are out of scope and must be flagged as requiring a protection and stability study. |

## 1.3 Controller standards

- **IEEE 2030.7-2017** specifies the microgrid controller's two core functions: **dispatch** and **transition** (connect, disconnect, resynchronize) [S02, H].
- **IEEE 2030.8-2018** defines how to test those functions [S03, H].

A Studio proposal should list "microgrid controller per IEEE 2030.7, tested per 2030.8" as a line item. It should not claim the controller behavior was validated by the hourly simulation.

## 1.4 Topologies the engine must support (v1)

| ID | Topology | Islanding source | Typical use |
|---|---|---|---|
| T1 | PV + BESS (AC-coupled, GFM BESS) | BESS | Schools, offices, short outages |
| T2 | PV + BESS + diesel/NG genset | BESS and genset | Critical facilities, long outages |
| T3 | Genset only (baseline) | Genset | Status-quo comparison |
| T4 | PV + genset (no BESS) | Genset | Fuel savings during outages only; genset minimum load binds hard (see 05) |
| T5 | BESS only (peak shaving + short backup) | BESS | Demand-charge-driven sites |

## 1.5 Failure modes (architecture level)

| Failure mode | How it happens | Detection/control in the Studio |
|---|---|---|
| "Solar keeps the lights on" claim with GFL-only PV | IEEE 1547 anti-islanding trips the PV inverter at grid loss [S04] | Rule: no islanded PV output unless a GFM source exists in the topology |
| Battery empty when the outage hits | Battery cycled for economics right before the outage | Outage simulation starts from the simulated SOC at that hour. Option: reserve a minimum SOC for resilience |
| Genset can't follow a big PV ramp | Low-inertia islanded bus | Flag a stability study. Engine enforces genset minimum load and spinning-reserve headroom |
| Transfer-switch and protection miscoordination | Fault-current contribution from inverters is ~1.1–1.5× rated, far below a synchronous machine | Out of scope for simulation. The proposal must list a protection study as a next step |
| Overstated seamless transfer | Break-before-make hardware | The proposal template requires an explicit "transition type" field |

## 1.6 Implications for the software team

1. The topology determines which simulation rules apply: **validate the topology first**, then run the engine.
2. Every proposal includes an **"engineering studies still required"** section: protection coordination, arc flash, stability and interconnection impact study. The hourly model cannot replace them.
