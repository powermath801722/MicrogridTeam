# 07. Economics, finance, tariffs and incentives

**Feeds:** economics/finance analyst, tariff & incentive analyst, proposal copywriter, red team. **Not tax or legal advice.** Every incentive line in a proposal must say "confirm with a qualified tax advisor."

## 7.1 Capital cost benchmarks (defaults; user-overridable)

| Item | Default | Range | Basis | Status |
|---|---|---|---|---|
| Commercial PV (roof, 100 kW–1 MW), installed | **$1.80/Wdc** | 1.40–2.60 | ATB 2024 commercial PV order of magnitude [S16, S54]; local quotes govern | M |
| Commercial PV carport | +$0.60/Wdc vs roof | 0.40–1.00 | Structural premium | M |
| Commercial BESS (2–4 h), installed | **$550/kWh** usable | 400–900 | ATB 2024 commercial battery [S16, S54]; pack trend down sharply [S17] | M |
| Diesel genset (100 kW–2 MW), installed incl. ATS | $700/kW | 450–1,100 | M | M |
| Microgrid controller, switchgear, protection, engineering | 10–20 % of DER capex, min $150k for a true islanding microgrid | | Microgrid cost study [S50] | M |
| Fire protection / LSFT-driven siting for BESS | 3–8 % of BESS capex | | NFPA 855-2026 [S08] | V |

**Rule:** the proposal shows which benchmark year and source each number came from. If the user enters a quote, the quote replaces the benchmark and is labelled as such.

**Trend context:** BNEF's 2025 survey shows stationary-storage pack prices down 45 % y/y to $70/kWh [S17, H]. Benchmarks older than ~18 months are likely high for BESS and should carry a warning.

## 7.2 O&M and replacements

| Item | Default |
|---|---|
| PV O&M | $18/kWdc-yr (M) |
| BESS O&M | $10/kWh-yr or 2.5 % of capex/yr (M) |
| Genset O&M | $15/kW-yr + $0.02/kWh run (M) |
| Inverter replacement | Year 13, $0.10/Wac (M) |
| BESS augmentation/replacement | Per the degradation schedule in 04 §4.3 |
| Escalation | O&M 2.5 %/yr; utility rates 2.0–3.0 %/yr (user) |

## 7.3 Financial metrics (engine definitions)

- **Cash flow**, year 0…N (default N = 25): −capex₀ + incentives (ITC in year 1) + tax shield from depreciation + energy savings + demand savings + export revenue − O&M − replacements − fuel.
- **NPV** at a nominal discount rate *r* (default 7 %). **IRR** by bisection, reported as "n/a" when there's no sign change. **Simple payback** and **discounted payback**.
- **LCOE (microgrid supply)** = NPV(costs) / NPV(energy delivered by the microgrid).
- **Resilience value** (optional, separate line) = avoided unserved critical kWh × user $/kWh [S22].
- **Depreciation:** 5-year MACRS for qualifying energy property [S30, M]. The basis is reduced by 50 % of the ITC. Bonus-depreciation eligibility changed under OBBBA, so the engine exposes it as a user toggle (default **off**) with a "verify" warning.

## 7.4 Federal tax credits after the One Big Beautiful Bill Act (OBBBA)

> This is the single highest-risk area for proposal accuracy. It's current as of 2026-12-01.

| Technology | Rule | Source |
|---|---|---|
| **Solar (48E ITC / 45Y PTC)** | Terminated for facilities **placed in service after Dec 31, 2027**, *unless* construction **began on or before Jul 4, 2026**. Then the normal begin-construction continuity rules apply (≈4-year safe harbor) [S26, S28, H] | H |
| Begin-construction method (solar/wind) | IRS Notice 2025-42: for the Jul 4, 2026 deadline, construction must be established by the **physical work test**. The 5 % safe harbor is no longer generally available for this purpose (with a limited small-solar exception) [S27, H] | H, re-verify details |
| **Energy storage (48E ITC)** | **Not** subject to the wind/solar termination, *including storage at a solar facility*. Phase-out starts for construction beginning in **2034** [S26, S28, H] | H |
| **Fuel cells** | 30 % 48E for construction beginning after 2025, without regard to emissions [S26, H] | H |
| **FEOC "material assistance"** | For construction beginning after 2025, projects must meet a non-prohibited-foreign-entity cost ratio. **Storage threshold: 55 % (2026), 60 % (2027), 65 % (2028), 70 % (2029), 75 % (2030+)** [S26, S29] | H/M |
| Domestic-content adder thresholds | 40 % (before Jun 16, 2025) → 45 % (to end 2025) → 50 % (2026) → 55 % (after 2026) [S26, S28] | H |
| Base / bonus rate | 6 % base; 30 % with prevailing wage & apprenticeship (or < 1 MWac exemption); +10 pp domestic content; +10 pp energy community (not modeled in v1) | M |

**Engine logic (v1):**
```
itc_rate(tech, begin_construction_date, placed_in_service_date, flags):
  if tech == "solar":
      if begin_construction_date > 2026-07-04 and placed_in_service_date > 2027-12-31: return 0
  if tech == "storage" and begin_construction_date.year >= 2034: apply phase-down schedule
  if tech in ("solar","storage") and begin_construction_date.year >= 2026 and not flags.feoc_compliant: return 0
  base = 0.30 if (flags.pwa or ac_size_mw < 1) else 0.06
  return base + (0.10 if flags.domestic_content else 0)
```
Because today is after Jul 4, 2026, a **new** solar project that hasn't already begun construction must be **placed in service by Dec 31, 2027** to get the ITC. The Studio shows this as a red deadline banner whenever solar ITC is applied.

**Red-team rule:** reject any proposal that applies a solar ITC without a begin-construction date and placed-in-service date, or that applies storage/solar ITC after 2025 without the FEOC attestation flag.

## 7.5 Tariffs

- Sources: the OpenEI **Utility Rate Database** API for real tariffs (v2) [S25, H]; in v1, a user-entered simple tariff.
- **v1 tariff schema:** energy charges by TOU period ($/kWh), monthly facility demand ($/kW), on-peak demand ($/kW), fixed charges ($/mo) and export compensation (net metering at retail, net billing at an avoided-cost rate, or none).
- **Net billing example:** California's Net Billing Tariff (D.22-12-056) values exports at avoided cost, far below retail. That raises the value of storage relative to PV-only [S52, H].

## 7.6 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Solar ITC applied to a project that can't meet the 2027 placed-in-service or 2026 BOC deadline | NPV overstated by ~30 % of PV capex | Date-gated `itc_rate`; red deadline banner |
| FEOC ignored | Credit disallowed | Required attestation flag |
| Demand savings computed on the annual peak instead of monthly billing demand | Wrong savings | Tariff engine computes per billing month |
| Using pack $/kWh as installed $/kWh | Capex understated 3–8× | Red-team check |
| No inverter/BESS replacement in a 25-year analysis | Overstated NPV | Replacements on by default |
| Resilience value buried inside NPV | Inflated economics | Shown separately; off in the base case |
| Real vs nominal discount-rate mismatch | Wrong NPV | Single nominal convention; escalation applied to nominal cash flows |
