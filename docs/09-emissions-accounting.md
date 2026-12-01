# 09. Emissions and carbon accounting

**Feeds:** energy-systems modeler, economics analyst, proposal copywriter, red team.

## 9.1 Two kinds of grid emission factors

| Factor | What it answers | Source | Use in Studio |
|---|---|---|---|
| **Average (location-based)** | "What is the average carbon intensity of the electricity I use?" | EPA **eGRID2023** subregion *total output* rates [S31, H] | Scope 2 location-based reporting [S33] |
| **Non-baseload** | Rough proxy for the plants that change output at the margin | eGRID non-baseload rates [S31, H] | Simple "avoided emissions" estimate |
| **Marginal (long-run / short-run, hourly)** | "What emissions change because of my project?" | NREL/NLR **Cambium** [S32, H] | Best practice for avoided-emissions claims (v2) |

### eGRID2023 subregion examples (lb CO₂e/MWh, total output) [S31, H]

| Subregion | Total output | Non-baseload |
|---|---|---|
| U.S. average | 770.9 | — |
| CAMX (California) | 430.0 | 961.2 |
| ERCT (Texas) | 736.6 | — |
| FRCC (Florida) | 784.8 | — |
| NEWE (New England) | 543.2 | 889.3 |
| NYUP (Upstate NY) | 242.8 | — |
| RFCW (RFC West) | 916.1 | 1,768.0 |
| SRMW (SERC Midwest) | 1,248.6 | 1,831.1 |

The engine ships the full eGRID2023 subregion table as a JSON data file, with the CO₂e total-output and non-baseload columns. It's looked up by subregion, which the user selects (or derives from ZIP in v2).

## 9.2 On-site combustion

- Diesel ≈10.2 kg CO₂/gal; natural gas ≈5.3 kg CO₂/therm [S56, H]. Genset emissions come from the fuel-curve output in 05 §5.1.

## 9.3 Studio reporting rules

1. **Report both** location-based Scope 2 (eGRID total) and avoided emissions (eGRID non-baseload in v1; Cambium hourly marginal in v2), clearly labelled.
2. **Net** = grid emissions avoided − added on-site combustion (genset test runs and outage runs).
3. Never claim "carbon neutral" or "zero emissions". The red team rejects those claims. The GHG Protocol market-based method needs contractual instruments (RECs), and the Studio doesn't model those [S33].

## 9.4 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Using average rates to claim avoided emissions | Usually understates the avoided emissions (often by half or more) or misstates them | Label choice explicitly; v2 marginal |
| Ignoring genset test-run emissions | Overstated net reduction | 52 h/yr default test schedule included |
| Wrong subregion | ±50 % error | Required field; show the value used |
| Unit mix-ups (lb vs kg, MWh vs kWh) | 1,000× or 2.2× errors | Unit tests on conversions |
