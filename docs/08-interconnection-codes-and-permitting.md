# 08. Interconnection, codes and permitting

**Feeds:** codes & standards reviewer, systems architect, proposal copywriter. **Not legal or engineering sign-off.** Proposals must recommend a licensed PE and the local AHJ/utility review.

## 8.1 The standards stack

| Layer | Standard | What it requires | Studio impact |
|---|---|---|---|
| DER–grid interface | **IEEE 1547-2018** [S04, H] | Voltage/frequency ride-through categories, voltage regulation (volt-var, volt-watt), anti-islanding, interoperability (IEEE 2030.5 / SunSpec / DNP3) | Inverters must be 1547-2018 compliant. Intentional islanding needs a microgrid design that coordinates with the utility |
| Conformance test | **IEEE 1547.1-2020** [S05, H] | Test procedures | Equipment list must cite certification |
| Inverter certification | **UL 1741 SB** [S06, M] | Grid-support functions tested to 1547.1 | Required "listed" attribute on inverter line items |
| Microgrid controller | **IEEE 2030.7 / 2030.8** [S02, S03, H] | Dispatch + transition functions; testing | Controller line item |
| Electrical code | **NEC 2026 (NFPA 70)** [S07, M] | Art. 690 PV; 705 interconnected sources (busbar "120 % rule", supply-side taps, power control systems); 706 ESS; 710 stand-alone; **702** optional standby. In 2026, 706.16 was deleted, so ESS backup sizing follows Art. 702 | Proposal "codes" section; busbar/interconnection-point check is a v2 calculator |
| ESS fire safety | **NFPA 855-2026**, UL 9540/9540A [S08–S10, H] | LSFT, spacing, access | See 04 §4.4 |
| Emergency power | **NFPA 110** [S51, M] | Level/Class for gensets | See 05 |
| Market participation | **FERC Order 2222** [S34, H] | DER aggregations in RTO/ISO markets | v2 revenue stream; v1 mentions only |

## 8.2 Interconnection process (typical, state-specific)

1. **Pre-application report:** feeder capacity and hosting capacity.
2. **Application**, by size tier: simplified (≤ ~25 kW), fast track (≤ ~2–5 MW depending on the state and screens), or study track.
3. **Screens:** penetration (often ≤15 % of line-section peak), short-circuit contribution, transformer loading.
4. **Supplemental review / impact studies:** if screens fail.
5. **Interconnection agreement** → permission to operate (PTO).

**Timelines:** distribution-level interconnection can take months. Transmission-level queues are measured in years (LBNL *Queued Up* [S44, M]). The proposal schedule includes an interconnection-duration assumption, default 6–12 months for BTM C&I, flagged as utility-dependent.

**Export limits:** many utilities approve faster when export is limited (non-export or a capped export via a UL 1741-certified Power Control System). The Studio supports an **export cap (kW)** that the engine enforces by curtailing PV.

## 8.3 Permitting

- AHJ building, electrical and fire permits; fire-department review for BESS.
- Automated residential permitting (SolarAPP+) exists for small systems [S53, M]. C&I microgrids still need plan review.

## 8.4 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Assuming export at full PV size on a constrained feeder | Interconnection denial or costly upgrades | Export-cap input; proposal note on hosting capacity |
| Inverters not UL 1741 SB / 1547-2018 | Utility rejects the application | Equipment schema `certifications[]` required |
| Intentional islanding without utility coordination | Safety hazard (back-feed) | Proposal requires an isolation device / transfer switch line item and a utility-coordination step |
| Code edition mismatch | Plans rejected | Proposal states editions assumed; "confirm local adoption" |
