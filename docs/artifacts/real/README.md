# docs/artifacts/real: public real-world reference site

These files come from **real public sources**. They replace invented numbers wherever a real document exists. The project owner has no private site documents, so this is the closest real equivalent of "attach the documents from the process you do by hand today": the interval data and the utility rate sheet a consultant would actually pull for a Tampa outpatient clinic.

| File | What it is | Source | Status |
|---|---|---|---|
| `hillsborough-outpatient-2018-8760.csv` | Hourly site load and critical load for a 40,000 sq ft outpatient clinic, 2018, LST hour-beginning, 8,760 rows | Derived from NREL ComStock End-Use Load Profiles [S57]: Hillsborough County (Tampa) outpatient aggregate of 22 building models, **actual 2018 weather**, scaled by floor area | Load: **H** (published dataset). Critical-load split: **user / V** (see below) |
| `teco-gsd-jan2026-tariff.json` | Tampa Electric schedule **GSD**, approved January 2026 rates, in the app's tariff format with the component breakdown | TECO C&I rate insert, January 2026 [S58]; tariff index and sheet numbers [S59] | Rates: **H** (modelled energy rate excludes the storm surcharge that ends Aug 2026). Net-metering export rule: **V** |

**How the load file was made** (reproducible; run from the repo root):
1. Download the source CSV (6.8 MB). The script checks its SHA-256, `81719dfe1744d9d9541c26ec2872a8144cfc246c3bd2764aa8e30a4c5252b115`, and warns if NREL republished it:
   ```bash
   curl -o comstock.csv "https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/end-use-load-profiles-for-us-building-stock/2021/comstock_amy2018_release_1/timeseries_aggregates/by_county/state=FL/g1200570-outpatient.csv"
   ```
2. Run the script:
   ```bash
   python3 -I scripts/make_real_site.py comstock.csv
   ```
3. Scaling: 40,000 / 9,239,123 sq ft represented. The 15-minute interval-ending kWh are summed into hour-beginning hours, which gives average kW.
4. Result: **795,853 kWh/yr (19.9 kWh/sq ft)**, peak **227.4 kW**, load factor **0.40**.

**Critical load (assumption, V).** ComStock reports end uses, not "critical" circuits. `critical_kw` is a documented share of each end use, which a facility engineer should replace with metered critical-panel data:
- refrigeration and pumps: 100 %
- interior equipment: 60 %
- water systems: 50 %
- HVAC: 35 %
- interior lighting: 30 %
- exterior lighting: 20 %

Result: average **39.2 kW**, peak **94.7 kW**.

**Limits:**
- A county aggregate of building models is not one real building's meter. It's the closest public stand-in for interval data, and the app labels it with its `synthetic` load tier (the v1 schema accepts L1/L2 for metered data and `synthetic` for anything modelled), because it is modelled, not metered.
- The tariff uses 30-minute billing demand; the model is hourly.

The older invented sample (`../sample-site-load-8760.csv`, `../sample-tariff.json`, "Bayview") stays as a test fixture, clearly labelled synthetic.
