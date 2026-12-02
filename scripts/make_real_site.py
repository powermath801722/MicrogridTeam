#!/usr/bin/env python3
"""Build the REAL-DATA reference site in docs/artifacts/real/ from public sources.

Inputs (public, no account needed):
  - NREL ComStock End-Use Load Profiles, release comstock_amy2018_release_1 (2021), county aggregate
    for Hillsborough County, FL (G1200570), building type Outpatient, actual 2018 weather:
    https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/end-use-load-profiles-for-us-building-stock/2021/comstock_amy2018_release_1/timeseries_aggregates/by_county/state=FL/g1200570-outpatient.csv
  - Tampa Electric (TECO) "Important Rate Information for Commercial and Industrial Customers",
    approved rates for January 2026, schedule GSD:
    https://www.tampaelectric.com/4ad05f/siteassets/files/rates/commratesinsert_jan2026.pdf

Usage:
    python3 -I scripts/make_real_site.py <path-to-downloaded-comstock-csv>

The script never fetches anything itself; download the CSV first (see docs/artifacts/real/README.md),
so the input is explicit and its SHA-256 is recorded.
"""
import csv
import hashlib
import json
import pathlib
import sys

FLOOR_AREA_SQFT = 40_000  # the clinic size used across the project (docs/artifacts/site-notes.md)
SRC_SHA256 = "81719dfe1744d9d9541c26ec2872a8144cfc246c3bd2764aa8e30a4c5252b115"

# Critical-load rule (ASSUMPTION, source "user", status V): which end uses a clinic keeps running in an outage.
CRITICAL_SHARE = {
    "out.electricity.refrigeration.energy_consumption": 1.00,       # vaccines, pharmacy, food
    "out.electricity.pumps.energy_consumption": 1.00,               # water, HVAC circulation
    "out.electricity.water_systems.energy_consumption": 0.50,
    "out.electricity.interior_equipment.energy_consumption": 0.60,  # medical equipment, IT
    "out.electricity.interior_lighting.energy_consumption": 0.30,   # egress + treatment areas
    "out.electricity.cooling.energy_consumption": 0.35,             # one shelter / treatment HVAC zone
    "out.electricity.fans.energy_consumption": 0.35,
    "out.electricity.heat_rejection.energy_consumption": 0.35,
    "out.electricity.heating.energy_consumption": 0.35,
    "out.electricity.heat_recovery.energy_consumption": 0.35,
    "out.electricity.exterior_lighting.energy_consumption": 0.20,
}
TOTAL = "out.electricity.total.energy_consumption"


def main(src):
    raw = pathlib.Path(src).read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != SRC_SHA256:
        print(f"WARNING: input SHA-256 {digest} differs from the recorded {SRC_SHA256} (NREL may have republished)")
    rows = list(csv.DictReader(raw.decode("utf-8").splitlines()))
    assert len(rows) == 35040, f"expected 35,040 15-minute rows, got {len(rows)}"
    area = float(rows[0]["floor_area_represented"])
    scale = FLOOR_AREA_SQFT / area
    site, crit = [0.0] * 8760, [0.0] * 8760
    for i, r in enumerate(rows):
        h = i // 4  # rows are interval-ENDING 00:15, 00:30, 00:45, 01:00 -> hour-beginning hour 0
        site[h] += float(r[TOTAL]) * scale          # kWh in the hour == average kW over the hour
        crit[h] += sum(float(r[k]) * s for k, s in CRITICAL_SHARE.items()) * scale
    out = pathlib.Path(__file__).resolve().parent.parent / "docs" / "artifacts" / "real"
    out.mkdir(parents=True, exist_ok=True)
    with open(out / "hillsborough-outpatient-2018-8760.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["timestamp_lst", "site_kw", "critical_kw"])
        for h in range(8760):
            d, hh = divmod(h, 24)
            # 2018 is not a leap year; build the date from the day-of-year
            import datetime as dt
            t = dt.datetime(2018, 1, 1) + dt.timedelta(days=d, hours=hh)
            w.writerow([t.strftime("%Y-%m-%d %H:%M"), round(site[h], 2), round(min(crit[h], site[h]), 2)])
    annual, peak = sum(site), max(site)
    print(f"source sha256={digest} models_used={rows[0]['models_used']} floor_area_represented={area:,.0f} sqft scale={scale:.6f}")
    print(f"annual_kWh={annual:,.0f} ({annual / FLOOR_AREA_SQFT:.1f} kWh/sqft) peak_kW={peak:.1f} avg_kW={annual / 8760:.1f} "
          f"load_factor={annual / 8760 / peak:.2f} critical_avg_kW={sum(crit) / 8760:.1f} critical_peak_kW={max(crit):.1f}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
