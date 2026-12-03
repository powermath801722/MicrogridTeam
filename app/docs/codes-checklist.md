# Codes and standards checklist (v1)

Owner: codes-standards-reviewer (Grace). Last reviewed: 2026-12-03 (v1-feedback item 2).
Machine-readable list: `app/src/content/codes.js` (`CODE_ITEMS`). The proposal shows it under "Codes and standards".

**This list is not a code-compliance determination and not engineering, legal or permit sign-off.** Each item names who must confirm it: a licensed professional engineer (PE), the authority having jurisdiction (AHJ) / fire marshal, the local electric utility, or the state or local air regulator. AHJs and utilities adopt editions on their own schedules, so confirm local adoption for every item.

Status key (from `docs/sources.md`): H = primary source checked; M = confirm before quoting; V = unverified. An edition that could not be confirmed from `docs/` is marked V.

## 1. Items

| ID | Standard / rule | Edition assumed | Applies when | Who confirms | Source | Status |
|---|---|---|---|---|---|---|
| CS-01 | IEEE 1547 anti-islanding and the grid-forming rule: islanded PV only with a battery inverter or genset present; the battery inverter is assumed to be grid-forming | IEEE 1547-2018 | Outage survival is reported | PE, utility | [S04] (docs/01 rule) | H |
| CS-02 | IEEE 1547 ride-through, volt-var/volt-watt, anti-islanding, interoperability settings | IEEE 1547-2018 | PV or BESS inverters on the grid | Utility, PE | [S04] | H |
| CS-03 | IEEE 1547.1 conformance testing cited per inverter model | IEEE 1547.1-2020 | PV or BESS inverters on the grid | Utility, PE | [S05] | H |
| CS-04 | UL 1741 SB inverter listing; export limit by a certified power control system or non-export scheme | UL 1741 3rd ed., Supplement SB | Inverters or export cap | Utility, AHJ, PE | [S06] | M |
| CS-05 | UL 9540 ESS system listing | Edition not stated in docs/ | BESS | AHJ, PE | [S10] | V |
| CS-06 | UL 9540A test report; 6th ed. installation-level large-scale fire test with post-deflagration scenario | UL 9540A 6th ed. | BESS | AHJ, PE | [S09] | H |
| CS-07 | NFPA 855 siting, spacing (wind-informed for outdoor enclosures), large-scale fire testing (§9.2.1), fire-department access, detection and suppression. The study includes a fire-protection cost line for indoor and outdoor siting (an indoor and an outdoor fraction of BESS cost, both V); it does not design setbacks, suppression or detection; confirm scope in the vendor quote | NFPA 855-2026 | BESS, indoor or outdoor | AHJ / fire marshal, PE | [S08], [S09] | H |
| CS-08 | NEC Art. 690 PV systems | NEC 2026 | PV | PE, AHJ | [S07] | M |
| CS-09 | NEC Art. 705 interconnection point (busbar rule, supply-side connection, power control systems); not calculated in v1 | NEC 2026 | Any parallel source | PE, AHJ, utility | [S07] | M |
| CS-10 | NEC Art. 706 ESS; 706.16 deleted in 2026, so backup sizing follows Art. 702 | NEC 2026 | BESS | PE, AHJ | [S07] | M |
| CS-11 | NEC Art. 702 optional standby sizing and transfer equipment | NEC 2026 | Loads served in an outage | PE, AHJ | [S07] | M |
| CS-12 | Emergency / legally required standby and healthcare loads: other NEC articles and NFPA 110 may apply; the AHJ may require a genset. The sizing search never removes an existing genset (D1 / REQ-ENG-16); a design entered without it is simulated but flagged (EXISTING_GENSET_REMOVED); removal and life-safety loads still need PE and AHJ confirmation | NEC 2026 (articles not in docs/) | Critical load includes life-safety loads | PE, AHJ | none | V |
| CS-13 | NEC Art. 710 stand-alone systems | NEC 2026 | Off-grid special case | PE, AHJ | [S07] | M |
| CS-14 | NFPA 110 Level and Class; fuel tank sized to the Class run time. If a Class is entered, the study checks tank run time at rated and design critical load against it (F-07, warning GENSET_TANK_BELOW_NFPA110_CLASS); when no Class is entered (the default; no UI input yet) the tank is not checked; it does not assign a Level or Class | Edition not stated in docs/ (a retailer lists 2025, unverified) | Genset | PE, AHJ | [S51] | V |
| CS-15 | IEEE 2030.7 controller dispatch and transition functions; IEEE 2030.8 controller testing | 2030.7-2017; 2030.8-2018 | Design can island | PE, utility | [S02], [S03] | H |
| CS-16 | FERC Order 2222 DER aggregation: mentioned only, no revenue modelled | Order No. 2222 (2020) | Owner seeks wholesale revenue | Utility (and RTO/ISO) | [S34] | H |
| CS-17 | Utility interconnection process: tier, screens, impact studies, agreement, PTO; hosting capacity, export cap and schedule are assumptions | State/utility-specific | Grid-connected design | Utility | [S44] | V |
| CS-18 | NSPS Subpart IIII: emergency CI engines 100 h/yr maintenance and readiness, ≤50 h non-emergency; emergency-only default | 40 CFR 60 Subpart IIII, current eCFR | Diesel genset | Air regulator | [S35] | H |
| CS-19 | State or local air permit for a new or modified genset; may be stricter than federal limits | Jurisdiction-specific | New genset or changed operation | Air regulator | none | V |

## 2. Proposal gate (every proposal must pass)

| # | Check | Basis | Engine/proposal status in v1 |
|---|---|---|---|
| G1 | Topology valid: islanded PV only with a grid-forming source; the proposal says why survival is 0 when there is none | docs/01 [S04] | Engine enforces (outage.js); proposal copy does not explain it (finding F-05) |
| G2 | Grid-forming capability of the battery inverter is stated as an assumption | docs/01 | Not stated (F-04) |
| G3 | Transition type (break-before-make or seamless) stated | docs/01 §1.2 | Not stated (F-06) |
| G4 | Inverter lines carry UL 1741 SB / IEEE 1547.1 certification fields | docs/08 §8.4 | No `certifications[]` in schema (F-09) |
| G5 | BESS listing (UL 9540, 9540A report, LSFT under 855-2026), siting note and fire-protection cost line | docs/04 §4.4 | Indoor and outdoor cost line: yes (F-02/F-13 fixed; both fractions are V). Setbacks, suppression and detection not designed |
| G6 | Genset: emergency-only by default; NSPS IIII limits; NFPA 110 Level/Class and tank sizing | docs/05 §5.2 | Emergency-only and IIII yes; tank checked only if a Class is entered (F-07; no UI input yet, default not checked); Level/Class not assigned by the study |
| G7 | Isolation device / transfer switch line item and a utility-coordination step | docs/08 §8.4 | Folded into the controls line; no explicit item (F-10) |
| G8 | Export cap and hosting-capacity note | docs/08 §8.2 | Engine supports the cap; proposal has no note (F-11) |
| G9 | Editions assumed and "confirm local adoption" | docs/08 §8.4 | Provided by CODE_ITEMS (this change) |
| G10 | "Engineering studies still required": protection coordination, arc flash, stability, interconnection impact study | docs/01 §1.6 | Section exists but does not list the studies (F-03) |
| G11 | Reviewer named per statement (PE, AHJ/fire marshal, utility, air regulator) | Team rule 7 | Yes, but air permits are assigned to the AHJ (F-08) |

## 3. What a PE must still confirm (not modelled in v1)

Protection coordination and short-circuit (inverter fault current is far below a synchronous machine, docs/01); arc flash; islanded stability with high PV and genset minimum load; spinning reserve (v3: a 10 % of load headroom, user assumption, status V, is enforced in islanded hours; the value needs confirmation in an islanding stability study); NEC 705 busbar / interconnection-point check; NEC 702 load calculation; NFPA 110 Level and Class; NFPA 855 siting and spacing; structural review for roof or carport PV.
