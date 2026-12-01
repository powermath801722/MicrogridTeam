# 04. Battery energy storage: chemistry, performance, degradation and safety

**Feeds:** energy-systems modeler, economics analyst, codes reviewer, red team.

## 4.1 Chemistry comparison

| Property | LFP (LiFePO₄) | NMC | Studio default |
|---|---|---|---|
| Stationary market share | Dominant and rising | Declining in stationary use | LFP |
| Pack price, 2025 avg (all segments) | **$81/kWh** | **$128/kWh** [S17, H] | |
| Stationary pack price, 2025 | **$70/kWh** (−45 % y/y) [S17, H] | | |
| Regional premium | N. America packs ≈44 % above China [S17, H] | | |
| Cycle life to 80 % SOH (lab, moderate C-rate, 25 °C) | Highest of the commercial chemistries tested; least sensitive to DoD | Shorter; more sensitive to high SOC and temperature [S38, H] | |
| Thermal-runaway onset | Higher; less energetic | Lower; more energetic | |
| Energy density | Lower | Higher | Not binding for stationary |

> **Pack vs installed system price.** Pack prices aren't what a commercial customer pays. Installed commercial BESS cost adds the PCS/inverter, BOS, EPC, interconnection, fire protection, soft costs and margin. It's typically several times the pack price per kWh for 100 kWh–5 MWh systems. Use the **NREL/NLR ATB commercial battery** benchmarks [S16, S54] for capex, and treat the pack price only as a trend indicator.

## 4.2 Performance parameters (engine inputs)

| Parameter | Symbol | Default (LFP, commercial) | Range | Note |
|---|---|---|---|---|
| Usable energy | E_usable | site-specific | | The nameplate × DoD distinction must be explicit |
| Power rating | P_max | site-specific | duration 1–4 h typical | |
| Round-trip efficiency (AC-AC) | η_rt | **0.88** | 0.80–0.92 | Split as √η per direction (charge, discharge) |
| Min/max SOC | SOC_min/max | 0.10 / 1.00 | | Resilience reserve is a separate optional floor |
| Auxiliary/HVAC load | P_aux | 0.5 % of kWh capacity as continuous kW (M) | | Matters for small systems in hot climates |
| Calendar fade | | ≈1.5 %/yr (M) | 1–2 %/yr | Temperature-dependent |
| Cycle fade | | ≈0.0035 % per full equivalent cycle (≈ 20 % at 6,000 FEC) (M) | | Use rainflow counting for partial cycles [S40] |

## 4.3 Degradation modelling

1. **v1 (required): an empirical semi-empirical model.**
   - Capacity at year *y* = 1 − (calendar fade × *y*) − (cycle fade × FEC accumulated).
   - FEC (full equivalent cycles) = Σ |discharge energy| / usable capacity.
   - The model is re-run each year of the project horizon with the degraded capacity, or with augmentation applied.
2. **v2 (recommended): a physics-informed life model.** Use NREL BLAST-Lite [S39] or a rainflow + stress-factor model (DoD, mean SOC, temperature, C-rate) [S40, H]. Cross-validate against the cycling data in [S38].

**Augmentation:** many contracts guarantee usable energy by adding modules at years ~5, 10 and 15 instead of oversizing upfront. The economics module needs an **augmentation schedule** option: add capacity when SOH drops below a threshold, at the then-projected $/kWh.

## 4.4 Safety and codes

- **UL 9540** lists the whole ESS. **UL 9540A** is the test method for thermal-runaway propagation [S10, S09].
- **NFPA 855-2026** (§9.2.1) now requires a representative ESS tested to UL 9540A **and large-scale fire testing**. That includes an extra unit-level test that **ignites the vent gases** when flammable gas release is a hazard, third-party-witnessed evidence that fire won't spread to an adjacent unit, and outdoor enclosure spacing analyzed with anticipated wind conditions [S08, S09, H].
- **UL 9540A 6th edition** adds the installation-level large-scale fire test with a post-deflagration condition [S09, H].
- Adoption depends on the jurisdiction: AHJs adopt NFPA editions on their own schedules. The Studio states the **edition assumed** and flags that local adoption must be confirmed.

**Studio implications:** the proposal must include (a) listing requirements (UL 9540, 9540A test report, LSFT where 855-2026 applies), (b) a siting note (outdoor enclosure spacing, setbacks, fire department access) and (c) a cost line for fire protection and detection. The red team rejects any proposal that sizes an indoor BESS without the fire-protection line.

## 4.5 Failure modes

| Failure mode | Effect | Control |
|---|---|---|
| Nameplate vs usable kWh confusion | 10–20 % overstated backup | Schema: `nameplate_kwh`, `usable_kwh` both required, with `usable ≤ nameplate` |
| No degradation in the 20-year economics | Overstated savings in later years; missed replacements | Degradation on by default; QA test that year-10 savings < year-1 savings for a cycling-dominant case |
| Round-trip efficiency applied twice | Underestimated value | Unit test: charge 100 kWh → discharge = 100 × η_rt |
| Simultaneous charge and discharge in one hour | Phantom arbitrage | Dispatch constraint plus a property test |
| Battery cycles for arbitrage until empty right before an outage | Resilience failure | Optional resilience SOC floor; report the trade-off (lost savings vs survival %) |
| Citing pack $/kWh as installed cost | Capex understated by multiples | Red-team rule; economics uses ATB system costs |
