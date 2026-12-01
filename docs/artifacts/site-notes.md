# Site notes: Bayview Community Health Center (SYNTHETIC sample)

> Fictional site made for testing and demos. Not a real facility. It contains no personal data.

| Field | Value |
|---|---|
| Location | Tampa Bay area, FL (lat 27.95, lon −82.46), eGRID subregion **FRCC** |
| Building | ~40,000 sq ft single-storey outpatient clinic + pharmacy; county-designated hurricane **resilience hub** |
| Hours | Mon–Fri 07:00–19:00, Sat 08:00–13:00; refrigeration, IT and security 24/7 |
| Interval data | `sample-site-load-8760.csv`, hourly, 2025, local standard time. Annual ≈1.26 GWh; peak ≈291 kW; average ≈144 kW |
| Critical load | Vaccine/medication refrigeration, pharmacy, IT/telecom, emergency lighting, one shelter HVAC zone. Average ≈66 kW, peak ≈99 kW (column `critical_kw`) |
| Existing backup | 150 kW diesel genset, 2009, permitted **emergency-only**; 500 gal belly tank; tested 1 h/week; failed to start once in 2024 |
| Resilience goal | Keep critical loads up for **72 h** after a hurricane, at ≥ 90 % of possible outage start times |
| Roof | ~2,600 m² usable flat roof (≈ 470 kWdc at 0.18 kW/m²), re-roofed 2021; plus a 60-space parking lot for a possible carport |
| Utility | Illustrative TOU + demand tariff `sample-tariff.json`; net-billing export at avoided cost |
| Interconnection | Single 480 V service, 800 A main; the utility indicated non-export or capped export approves faster |
| Budget | County capital budget up to $1.6M; grant match available for resilience |
| Schedule | Board wants construction to start in Q2 2027 → solar must be **placed in service by Dec 31, 2027** to claim the ITC (OBBBA; see docs/07) |
