#!/usr/bin/env python3
"""Generate the SYNTHETIC sample-site interval data in docs/artifacts/ (deterministic, seed 21).

Site: "Bayview Community Health Center" (fictional), Tampa FL area, ~40,000 sq ft outpatient
clinic that doubles as a county hurricane resilience hub. Not real data. Year 2025, local
standard time (EST, UTC-5, no DST), hour-beginning timestamps, 8,760 rows.
"""
import csv, math, random, datetime as dt, pathlib

random.seed(21)
out = pathlib.Path(__file__).resolve().parent.parent / "docs" / "artifacts"
out.mkdir(parents=True, exist_ok=True)
t0 = dt.datetime(2025, 1, 1)
rows = []
for h in range(8760):
    t = t0 + dt.timedelta(hours=h)
    doy, hr, wd = t.timetuple().tm_yday, t.hour, t.weekday()
    cool = 0.5 + 0.5 * math.cos(2 * math.pi * (doy - 200) / 365)          # summer cooling peak
    occupied = (wd < 5 and 7 <= hr < 19) or (wd == 5 and 8 <= hr < 13)
    base = 62.0                                                             # 24/7 refrigeration, IT, lighting
    hvac = (55 + 95 * cool) * (1.0 if occupied else 0.35) * (0.6 + 0.4 * math.sin(math.pi * max(0, hr - 6) / 14) if 6 <= hr <= 20 else 0.6)
    plug = 70.0 if occupied else 8.0
    kw = base + hvac + plug + random.gauss(0, 4)
    critical = 48.0 + 0.45 * hvac * (0.7 if occupied else 1.0) + random.gauss(0, 2)   # meds fridge, IT, pharmacy, shelter HVAC zone
    rows.append((t.strftime("%Y-%m-%d %H:%M"), round(max(kw, 40), 1), round(min(max(critical, 35), kw), 1)))

with open(out / "sample-site-load-8760.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["timestamp_lst", "site_kw", "critical_kw"])
    w.writerows(rows)

kw = [r[1] for r in rows]; ck = [r[2] for r in rows]
print(f"rows={len(rows)} annual_kWh={sum(kw):,.0f} peak_kW={max(kw):.1f} avg_kW={sum(kw)/8760:.1f} "
      f"critical_avg_kW={sum(ck)/8760:.1f} critical_peak_kW={max(ck):.1f}")
