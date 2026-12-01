# 02. Solar resource and PV performance modeling

**Feeds:** energy-systems modeler, backend/API engineer, QA. 

## 2.1 Data sources

| Source | What it gives | Access | Status |
|---|---|---|---|
| **PVWatts V8 API** (`GET /api/pvwatts/v8`) | Hourly (8,760) AC output for a system definition. Uses 2020 TMY from NSRDB PSM V3/V4 (Americas: GOES; Asia-Pacific: Himawari; Europe/Africa: Meteosat) [S11] | Free API key from the NLR developer network. `DEMO_KEY` is heavily rate-limited | H |
| **NSRDB** | Gridded TMY and single-year irradiance (GHI/DNI/DHI), temperature, wind, 1998–present [S12] | API key | H |
| **pvlib python** | Open-source transposition, temperature and IV models for independent cross-checks [S15] | Open source | H |
| **SAM** | Detailed PV + battery + financial models. Good as a reference to validate the Studio [S43] | Desktop/SDK | H |

**Studio decision (recommended):** call PVWatts V8 server-side with `timeframe=hourly` through a Netlify Function, keeping the key in the `NREL_API_KEY` env var. **Ship an offline fallback**: bundled, pre-fetched hourly profiles for the sample sites, plus a clear-sky × monthly clearness-index synthesizer. The app must still work and be testable with no key, and it must label which source produced the profile.

## 2.2 PVWatts V8 inputs and defaults [S11, S13]

| Input | Meaning | Typical value | Note |
|---|---|---|---|
| `system_capacity` | DC nameplate, kW | site-specific | |
| `module_type` | 0 standard, 1 premium, 2 thin film | 0 or 1 | Changes the temperature coefficient |
| `array_type` | 0 fixed open rack, 1 fixed roof, 2 1-axis, 3 1-axis backtrack, 4 2-axis | 1 (roof) or 0 (carport/ground) | Roof mount runs hotter |
| `tilt`, `azimuth` | degrees | tilt ≈ latitude for annual max; azimuth 180° (N. hemisphere) | Flat-roof commercial often 5–10° |
| `losses` | total system loss % | **14 %** default | Breakdown: soiling 2, shading 3, snow 0, mismatch 2, wiring 2, connections 0.5, LID 1.5, nameplate 1, age 0, availability 3 → combined multiplicatively ≈14.08 % [S13] |
| `dc_ac_ratio` | DC/AC sizing | 1.2 default; 1.3–1.4 common | Above ~1.3, clipping becomes material. DC-coupled storage can recapture it |
| `inv_eff` | inverter efficiency % | 96 | |
| `bifaciality`, `albedo` | bifacial gain | 0.7 / 0.2–0.3 | Only for bifacial modules on high-albedo surfaces |

**Worked reference (from the API docs example):** 4 kW, Boulder (40, −105), roof-fixed, tilt 10, 14 % losses → `ac_annual` ≈ 4,131 kWh, capacity factor ≈ 11.8 % [S11]. QA uses this as a **schema-and-sanity golden** for the API wrapper. It checks response parsing; the docs example's monthly values are illustrative, so it's not a performance claim.

## 2.3 Typical specific yield (rule-of-thumb ranges, M)

| Climate | kWh/kWdc/yr (fixed tilt) | Capacity factor (AC, dc_ac 1.2) |
|---|---|---|
| U.S. Southwest | 1,600–1,900 | 20–24 % |
| Florida / Gulf Coast | 1,350–1,550 | 17–19 % |
| Mid-Atlantic / Midwest | 1,150–1,350 | 14–17 % |
| Pacific Northwest | 1,000–1,200 | 12–15 % |

Use these ranges only for **plausibility checks** in QA, e.g. "yield outside 700–2,200 kWh/kW/yr → warn". Never use them as model inputs.

## 2.4 Degradation and lifetime

- The median module degradation is ≈**0.5 %/yr**, with a long tail toward 1 %/yr+ in hot climates and for older technologies [S14, H]. Studio default: 0.5 %/yr, configurable from 0.25 to 1.0.
- Inverter replacement is around year 12–15. The economics module must schedule it (see 07).

## 2.5 Weather variability: why TMY is not enough for resilience

TMY means *typical* meteorological year. It deliberately excludes extreme months. Resilience claims like "survives a 72-hour outage" are dominated by **bad-weather days**, such as cloudy hurricane aftermaths.

- **v1:** report outage survival over the TMY year, with an explicit caveat.
- **v2:** add a "worst week" stress case. Scale PV down to the P10 daily irradiance, or use single-year NSRDB data for a known storm year.

## 2.6 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Time-zone / DST misalignment between the PV profile (local standard time in PVWatts) and the load data (often local clock time with DST) | Solar peak shifted 1 h → wrong battery dispatch and peak shaving | Engine converts all series to local standard time; QA test with a known solar-noon hour |
| Leap-year 8,784-hour load files | Array length mismatch | Drop Feb 29 or reject with a clear message |
| kW vs kWh confusion for 15-min data | 4× error | Detect the interval from timestamps, convert to hourly mean kW |
| AC/DC capacity mixed up | ~20 % sizing error | UI labels kWdc vs kWac everywhere; schema enforces both |
| Using monthly bills ÷ 730 h as "load" | Hides peaks; peak shaving and outage results meaningless | Allow it only as the explicitly-labelled "synthetic profile" path using a ComStock building-type shape [S24] |
