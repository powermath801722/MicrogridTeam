# Master bibliography (S01–S59)

**Read-only input for agents. Never an output.** Agents cite `[S##]` and report new sources in their own output; humans curate this file.

**Verification status:**
- **H** = primary source, checked against the publisher's page or document during research (2026-12-01).
- **M** = reputable secondary source, or a primary source recalled but not re-opened this session. Confirm the exact numbers before quoting them in a proposal.
- **V** = vendor, press or unverified. Never present a V claim as settled.

> **Note on NREL:** NREL's websites now carry the **National Laboratory of the Rockies (NLR)** name, on domains such as `developer.nlr.gov`, `atb.nlr.gov`, `docs.nlr.gov` and `nsrdb.nlr.gov`. Older documents and URLs say NREL. Both names refer to the same laboratory and datasets in this corpus.

| ID | Source | Topic | Status | URL |
|---|---|---|---|---|
| S01 | U.S. DOE Office of Electricity, Microgrid Program: definition of a microgrid ("a group of interconnected loads and DERs within clearly defined electrical boundaries that acts as a single controllable entity… can connect and disconnect from the grid") | 01 | M | https://www.energy.gov/oe/microgrids |
| S02 | IEEE Std 2030.7-2017, Specification of Microgrid Controllers | 01 | H | https://standards.ieee.org/ieee/2030.7/5941/ |
| S03 | IEEE Std 2030.8-2018, Testing of Microgrid Controllers | 01 | H | https://standards.ieee.org/ieee/2030.8/6164/ |
| S04 | IEEE Std 1547-2018, Interconnection and Interoperability of DERs with Electric Power System Interfaces | 08 | H | https://standards.ieee.org/ieee/1547/5915/ |
| S05 | IEEE Std 1547.1-2020, Conformance Test Procedures for IEEE 1547 | 08 | H | https://standards.ieee.org/ieee/1547.1/6017/ |
| S06 | UL 1741, 3rd ed., Supplement SB (grid-support inverter testing to IEEE 1547.1) | 08 | M | https://www.ul.com/services/ul-1741-sb |
| S07 | NFPA 70, National Electrical Code 2026 (Arts. 690, 702, 705, 706, 710); 706.16 deleted in 2026, so ESS backup sizing follows Art. 702 | 08 | M | https://www.nfpa.org/codes-and-standards/nfpa-70-standard-development/70 |
| S08 | NFPA 855-2026, Installation of Stationary Energy Storage Systems: §9.2.1 large-scale fire testing, ignition of vent gases, wind-informed enclosure spacing (summarized by UL, Mayfield, Code Red) | 04, 08 | H | https://www.ul.com/thecodeauthority/knowledge/understanding-UL-9540A-NFPA-855 |
| S09 | UL 9540A, 6th ed.: installation-level large-scale fire test; post-deflagration scenario | 04 | H | https://courses.mayfield.energy/blog/2026-nfpa-855-chapter-9-9-2-1-testing |
| S10 | UL 9540, Energy Storage Systems and Equipment (system listing) | 04 | M | https://www.ul.com/services/energy-storage-system-testing-and-certification |
| S11 | NLR Developer Network, PVWatts V8 API (`GET /api/pvwatts/v8`); 2020 TMY NSRDB weather; inputs incl. losses, dc_ac_ratio, inv_eff, bifaciality; `timeframe=hourly` returns 8,760 values | 02, 10 | H | https://developer.nlr.gov/docs/solar/pvwatts/v8/ |
| S12 | National Solar Radiation Database (NSRDB), PSM V3/V4 TMY and single-year data | 02 | H | https://nsrdb.nlr.gov/ |
| S13 | Dobos, A. (2014). *PVWatts Version 5 Manual*. NREL/TP-6A20-62641. Default 14% system loss breakdown; temperature model | 02 | H | https://docs.nlr.gov/docs/fy14osti/62641.pdf |
| S14 | Jordan, D.C. & Kurtz, S.R. (2013). Photovoltaic degradation rates: an analytical review. *Prog. Photovolt.* 21:12–29. Median ≈0.5 %/yr | 02 | H | https://doi.org/10.1002/pip.1182 |
| S15 | Holmgren, W.F., Hansen, C.W., Mikofski, M.A. (2018). pvlib python. *JOSS* 3(29):884 | 02, 10 | H | https://doi.org/10.21105/joss.00884 |
| S16 | NREL/NLR Annual Technology Baseline (ATB) 2024: utility, commercial and residential battery storage and PV cost/performance | 07 | H | https://atb.nlr.gov/electricity/2024/utility-scale_battery_storage |
| S17 | BloombergNEF (Dec 9, 2025). *2025 Lithium-Ion Battery Price Survey* press release: average pack $108/kWh (−8 %); stationary storage $70/kWh (−45 %); LFP $81/kWh, NMC $128/kWh; N. America packs 44 % above China | 04, 07 | H | https://about.bnef.com/insights/clean-transport/lithium-ion-battery-pack-prices-fall-to-108-per-kilowatt-hour-despite-rising-metal-prices-bloombergnef/ |
| S18 | Lazard, *Levelized Cost of Energy+* (annual; 2025 edition) | 07 | M | https://www.lazard.com/research-insights/levelized-cost-of-energyplus/ |
| S19 | NREL/NLR REopt resilience: optimizes PV, wind, storage and generators to sustain critical load; outage simulator runs 8,760 cases (an outage starting every hour) | 06, 10 | H | https://docs.nlr.gov/docs/fy20osti/76678.pdf |
| S20 | REopt.jl open-source MILP model (NatLabRockies/NREL GitHub) and API documentation | 06, 10 | M | https://github.com/NREL/REopt.jl |
| S21 | HOMER Pro user manual: load-following vs cycle-charging dispatch; generator fuel curve (intercept + slope); minimum load ratio | 05, 06 | M | https://homerenergy.com/products/pro/docs/latest/index.html |
| S22 | LBNL, *ICE Calculator 2.0: Final Report for Phase 1* (May 2025); customer interruption cost per event, per kW and per unserved kWh by customer class and duration | 03, 07 | H | https://emp.lbl.gov/publications/ice-calculator-20-final-report-phase |
| S23 | LBNL, *ICE Calculator 2 Initiative, NRECA final report* (Oct 28, 2026) | 03 | H | https://eta-publications.lbl.gov/sites/default/files/2026-10/ice_2.0_nreca_final_report_28oct2026.pdf |
| S24 | NREL End-Use Load Profiles (ComStock/ResStock), calibrated 15-min profiles for U.S. building stock (Wilson et al. 2021) | 03 | H | https://www.nlr.gov/buildings/end-use-load-profiles |
| S25 | OpenEI Utility Rate Database (URDB) and API | 07 | H | https://openei.org/wiki/Utility_Rate_Database |
| S26 | Sidley Austin (Jul 2025). OBBBA: 45Y/48E terminated for wind and solar placed in service after 2027 unless construction begins by Jul 4, 2026; storage phases out from 2034 | 07 | H | https://www.sidley.com/en/insights/newsupdates/2025/07/the-one-big-beautiful-bill-act-navigating-the-new-energy-landscape |
| S27 | IRS Notice 2025-42, beginning of construction for 45Y/48E wind and solar (physical work test; construction begun before Jul 5, 2026) | 07 | H | https://www.irs.gov/pub/irs-drop/n-25-42.pdf |
| S28 | Stoel Rives: OBBBA phase-out does not apply to energy-storage ITC, incl. storage at a wind/solar facility; FEOC material-assistance thresholds | 07 | H | https://www.stoel.com/insights/publications/the-one-big-beautiful-bill-modifies-renewable-energy-tax-credits |
| S29 | Energy Toolbase: FEOC non-PFE cost-ratio thresholds, storage 55 % (2026) → 75 % (2030–33) | 07 | M | https://www.energytoolbase.com/big-beautiful-bill/renewable-credits-energy-resources/ |
| S30 | 26 U.S.C. §168(e)(3)(B)(vi): 5-year MACRS for energy property; bonus-depreciation changes in OBBBA must be re-verified per project | 07 | M | https://www.law.cornell.edu/uscode/text/26/168 |
| S31 | U.S. EPA, eGRID2023 summary tables (released 2025): subregion total and non-baseload output emission rates, lb/MWh; U.S. avg CO2e 770.9 lb/MWh | 09 | H | https://www.epa.gov/egrid/summary-data |
| S32 | NREL/NLR Cambium 2024: hourly long-run and short-run marginal emission rates by scenario | 09 | H | https://www.nlr.gov/analysis/cambium |
| S33 | WRI/WBCSD, *GHG Protocol Scope 2 Guidance* (2015): location- vs market-based methods | 09 | H | https://ghgprotocol.org/scope-2-guidance |
| S34 | FERC Order No. 2222 (2020): DER aggregations in RTO/ISO markets | 08 | H | https://www.ferc.gov/media/ferc-order-no-2222-fact-sheet |
| S35 | 40 CFR Part 60 Subpart IIII (stationary CI engines): emergency engines limited to 100 h/yr for maintenance/readiness, of which ≤50 h non-emergency | 05 | H | https://www.ecfr.gov/current/title-40/chapter-I/subchapter-C/part-60/subpart-IIII |
| S36 | Marqusee, J. & Jenket, D. (2020). Reliability of emergency and standby diesel generators. *Applied Energy* 268:114918 (fail-to-start/fail-to-run rates) | 05 | H | https://doi.org/10.1016/j.apenergy.2020.114918 |
| S37 | Marqusee, J., Becker, W., Ericson, S. (2021). Resilience and economics of microgrids with PV, battery storage, and networked diesel generators. *Advances in Applied Energy* 3:100049 | 03, 05, 06 | H | https://doi.org/10.1016/j.adapen.2021.100049 |
| S38 | Preger, Y. et al. (2020). Degradation of commercial lithium-ion cells as a function of chemistry and cycling conditions. *J. Electrochem. Soc.* 167:120532 | 04 | H | https://doi.org/10.1149/1945-7111/abae37 |
| S39 | NREL/NLR BLAST-Lite battery lifetime models (Smith et al.) | 04 | M | https://github.com/NREL/BLAST-Lite |
| S40 | Xu, B. et al. (2018). Modeling of lithium-ion battery degradation for cell life assessment. *IEEE Trans. Smart Grid* 9(2):1131–1140 (rainflow cycle counting) | 04 | H | https://doi.org/10.1109/TSG.2016.2578950 |
| S41 | Lasseter, R.H. & Paigi, P. (2004). Microgrid: a conceptual solution. *IEEE PESC* (CERTS microgrid) | 01 | H | https://doi.org/10.1109/PESC.2004.1354758 |
| S42 | Hatziargyriou, N. et al. (2007). Microgrids. *IEEE Power and Energy Magazine* 5(4):78–94 | 01 | H | https://doi.org/10.1109/MPAE.2007.376583 |
| S43 | Blair, N. et al. (2018). *System Advisor Model (SAM) General Description*. NREL/TP-6A20-70414 | 10 | H | https://sam.nlr.gov/ |
| S44 | LBNL, *Queued Up*: interconnection queue characteristics (annual) | 08 | M | https://emp.lbl.gov/queues |
| S45 | Netlify Docs: Functions, environment variables, `netlify.toml`, synchronous function limits | 10 | H | https://docs.netlify.com/functions/overview/ |
| S46 | OWASP Top 10 for LLM Applications (2025): prompt injection, sensitive information disclosure | 10 | H | https://genai.owasp.org/llm-top-10/ |
| S47 | Anthropic, Messages API and tool-use documentation | 10 | H | https://docs.claude.com/en/api/messages |
| S48 | IEEE Std 1366-2022, Guide for Electric Power Distribution Reliability Indices (SAIDI, SAIFI, CAIDI, major event days) | 03 | H | https://standards.ieee.org/ieee/1366/10567/ |
| S49 | U.S. EIA, Form EIA-861 reliability data (SAIDI/SAIFI with and without major event days, by utility) | 03 | H | https://www.eia.gov/electricity/data/eia861/ |
| S50 | Giraldez, J. et al. (2018). *Phase I Microgrid Cost Study*. NREL/TP-7A40-67821 | 07 | M | https://docs.nlr.gov/docs/fy19osti/67821.pdf |
| S51 | NFPA 110, Emergency and Standby Power Systems (Level 1/2, Class = run hours) | 05 | M | https://www.nfpa.org/codes-and-standards/nfpa-110-standard-development/110 |
| S52 | CPUC Decision D.22-12-056 (Net Billing Tariff, "NEM 3.0") | 07 | H | https://docs.cpuc.ca.gov/PublishedDocs/Published/G000/M499/K823/499823262.PDF |
| S53 | NREL/NLR SolarAPP+ automated residential permitting | 08 | M | https://solarapp.nlr.gov/ |
| S54 | NREL/NLR, *ATB 2024 Electricity Update* presentation (commercial/residential battery and PV-plus-battery) | 07 | H | https://docs.nlr.gov/docs/fy24osti/89960.pdf |
| S55 | IRS Notice 2025-08 and successors (domestic-content safe harbor tables for 48E) | 07 | M | https://www.irs.gov/credits-deductions/domestic-content-bonus-credit |
| S56 | EPA, AP-42 Ch. 3.3/3.4 emission factors for diesel engines; diesel CO2 ≈10.2 kg/gal (EPA GHG emission factors hub) | 09 | H | https://www.epa.gov/climateleadership/ghg-emission-factors-hub |
| S57 | NREL, *End-Use Load Profiles for the U.S. Building Stock*, ComStock release `comstock_amy2018_release_1` (2021), county aggregate G1200570 (Hillsborough Co., FL), Outpatient, 15-min, actual 2018 weather (OEDI) | 03, artifacts | H | https://oedi-data-lake.s3.amazonaws.com/nrel-pds-building-stock/end-use-load-profiles-for-us-building-stock/2021/comstock_amy2018_release_1/timeseries_aggregates/by_county/state=FL/g1200570-outpatient.csv |
| S58 | Tampa Electric, *Important Rate Information for Commercial and Industrial Customers*, approved rates January 2026 (GSD: $19.06/kW demand + $4.68/kW clauses; 0.815¢ energy + 3.516¢ fuel + 0.072¢ environmental + 1.035¢ storm surcharge to Aug 2026; $1.12/day) | 07, artifacts | H | https://www.tampaelectric.com/4ad05f/siteassets/files/rates/commratesinsert_jan2026.pdf |
| S59 | Tampa Electric tariff, Section 6 (rate schedule index; GSD sheet 6.080, GSDT 6.330; 30-minute billing demand definitions) | 07, artifacts | H | https://www.tampaelectric.com/siteassets/files/tariff/tariffsection6.pdf |
