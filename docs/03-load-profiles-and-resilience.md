# 03. Load profiling and resilience requirements

**Feeds:** product manager, energy-systems modeler, data/schema engineer, economics analyst.

## 3.1 Load data hierarchy (best to worst)

| Tier | Data | Resolution | Use | Confidence |
|---|---|---|---|---|
| L1 | Utility interval data (Green Button CSV, AMI export) | 15-min / hourly, ≥12 months | Sizing, peak shaving, outage sim | High |
| L2 | Building automation / submeter data | 1–15 min | Critical-load fraction | High (if critical circuits metered) |
| L3 | 12 monthly bills (kWh + peak kW) | Monthly | Scale a synthetic shape | Medium |
| L4 | Building type + floor area only | none | Synthetic profile from ComStock/ResStock [S24] | Low, screening only |

The Studio must **display the tier** on every result and in the proposal. L3 and L4 results carry a "screening estimate" banner.

**Synthetic shape scaling (L3):** take the normalized ComStock hourly shape for the building type and climate zone. Scale each month so energy matches the bill kWh. Then check that the scaled monthly peak is within ±15 % of the billed peak kW. If not, warn that the shape doesn't fit this site.

## 3.2 Critical load

Critical load is the subset that must run during an outage: life safety, refrigeration, IT, pumps and communications. Typical ranges are 15–40 % of average load for offices and schools, 40–80 % for clinics and water plants, and 100 % for data closets (M).

- **Input options:** a % of the full load profile; a flat kW; or a separate critical-load CSV.
- **Engine rule:** in islanded hours only the critical load is served. Unserved critical energy is reported in kWh and in hours.

## 3.3 Outage statistics and reliability indices

- **SAIDI** (minutes of interruption per customer per year) and **SAIFI** (interruptions per customer per year) are defined in IEEE 1366, with and without major event days (MEDs) [S48, H].
- Utility-level values are published in EIA-861 [S49, H]. Resilience design is driven by **MED-type long outages** (hurricanes, wildfire shutoffs, ice storms), which averages hide.

**Studio approach (mirrors REopt [S19, H]):**
1. The user picks a **design outage duration** (e.g., 24, 72 or 168 h).
2. The engine simulates that outage **starting at each of the 8,760 hours**, with SOC and generator fuel as they would be at that hour.
3. It reports the **fraction of start hours fully survived**, plus a survival curve (probability of surviving ≥ *d* hours, for *d* = 1…336).

REopt's tutorial example reports results in this form, e.g. "sustains the critical load for 72 % of all potential 168-hour outages" [S19].

## 3.4 Value of resilience

- LBNL's **ICE Calculator 2.0** estimates customer interruption costs per event, per average kW and per unserved kWh, by customer class (residential, small and medium C&I, large C&I) and duration [S22, S23, H].
- **Studio use:** an optional "avoided outage cost" benefit line. The user enters $/unserved-kWh, or a $/event value by duration, with an ICE-derived suggestion. **It is excluded from the base-case NPV by default**, because it's an uncertain, non-cash benefit. It's shown separately as a "resilience value" sensitivity.

## 3.5 Generator reliability is not 100 %

Empirical studies of emergency diesel gensets find non-trivial **fail-to-start and fail-to-run probabilities**. Long outages are therefore much less reliable with a single genset than nameplate math suggests. Networked or redundant gensets and PV+BESS improve the survival probability [S36, S37, H].

- **v1:** report deterministic survival, with a caveat.
- **v2:** a Monte Carlo option using fail-to-start and fail-to-run rates from [S36].

## 3.6 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Sizing to the full building load instead of the critical load | Massive oversizing | Critical-load input is required for resilience mode |
| Ignoring motor starting / inrush | Islanded inverter trips | Proposal note: inverter surge rating ≥ largest motor LRA; flag for an engineering study |
| Assuming the outage starts at 100 % SOC | Overstated survival | Simulate the actual SOC per start hour |
| Assuming unlimited fuel | Overstated long-outage survival | Fuel tank size (gal) is a required genset input |
| Weekday/holiday misalignment when shifting a load year onto a TMY year | Weekend peaks moved to weekdays | Align by day-of-week, not calendar date; QA test |
