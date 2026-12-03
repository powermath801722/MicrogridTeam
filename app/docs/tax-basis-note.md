# Tax-basis note: ITC and MACRS basis at the proposed price (v3, open items from v2.1)

Author: tariff-incentive-analyst (Elena). Date: 2026-12-03. **This is not tax advice.** The tax conclusions below need sign-off from a qualified tax adviser (CPA or tax counsel experienced in §48/§48E energy credits) before anyone relies on them externally.

Status: H = checked against the primary source; M = standard reference or reputable secondary source, re-check; V = not verified against the primary text in this session. Primary-text fetches failed: law.cornell.edu and uscode.house.gov are outside this session's network allow-list, so no statute or regulation text was read directly. As a result, **no conclusion below is H.**

## Context

`financeAtPrice` (`app/src/engine/finance.js`) sets the customer's ITC basis to the **priced** solar and storage lines (cost plus markup). It spreads any `contingency` line **pro rata** across every line, including the ITC-eligible ones. The MACRS basis is the total price, contingency included, minus 0.5 × ITC [S30 M]. The genset, controls and isolation-device lines have `itc_tech: null`.

## Q1. Is the ITC basis the full price paid, including markup and installation?

**Finding: yes for an arm's-length purchase, as long as the amount is allocable to the solar or storage property. Status: M.**

- The ITC is a percentage of the "qualified investment", which is the **basis** of the qualified facility or energy storage technology placed in service in the year (§48E(b); the same structure as §48(a)(1)). This is in the statute, but the text was not read this session (V).
- Basis is **cost** (§1012). Cost includes amounts capitalised to acquire the asset and make it ready for use: purchase price, freight, and installation labour and site work that are directly part of the property. A developer's markup in an arm's-length contract is part of the purchaser's cost. Status: M (general tax principle).
- Caveats for the adviser:
  1. The price has to be **allocated** between eligible property (PV, BESS, and their integral parts) and ineligible property (genset, controller, buildings, roads, fencing). Pricing per line, as `pricing.js` does, is consistent with this. A single markup that loads ineligible costs onto eligible lines would not be.
  2. In related-party or sale-leaseback deals the IRS scrutinises a price above fair market value (basis "step-up"). Not modelled. Status: V.
  3. Interconnection property is a separate addition to qualified investment, not part of the facility's basis (see Q3).

**Engine impact:** none. Pricing each solar and storage line with its own markup is consistent with this finding.

## Q2. Should contingency count toward the basis?

**Finding: a contingency *allowance* is not a cost until it is spent. When it is spent, it attaches to whatever work it paid for, which may or may not be eligible property. Status: M (follows from §1012 cost basis; for accrual taxpayers a cost is incurred only once all-events and economic performance are met, §461(h), V).**

- If contingency is spent on PV or BESS scope, that amount becomes basis of that property. If it is spent on genset, controls or site work, it does not.
- Pro-rata allocation assumes contingency is (a) spent in full and (b) spent in the same mix as the base price. Neither is known when the proposal is written.
- Exception for the adviser: a **lump-sum fixed-price** contract that has contingency built in, owed whether or not it is used, is simply part of the price paid. Q1 then applies, subject to allocation.

**Recommendation (conservative):** keep contingency in the year-0 cash outflow, which is worst case for the customer. Exclude it from **both** the ITC basis and the MACRS basis. Show a note that contingency spent on eligible scope may add to the basis once it is incurred, and that this is a question for the tax adviser.

## Q3. Do controls or interconnection lines qualify as energy property?

**Microgrid controller and switchgear (`controls`): exclude. Status: V.**
- IRA added "qualified microgrid controllers" as energy property under §48, but §48 applies only to construction that began before 2025. §48E covers qualified facilities and energy storage technology, and a stand-alone microgrid controller is neither. Not verified against the statute text.
- The final §48 regulations (TD 10015, 89 FR 100598, 2024-12-12; §1.48-14) treat power conditioning and transfer equipment, and software that optimises the energy property, as **integral parts** of that property. This applies only when the taxpayer owns the energy property the part serves [secondary: Gibson Dunn; Novogradac; M]. A battery EMS/BMS or PV inverter bundled into the vendor's PV or BESS quote is already inside the `pv` and `bess` lines. A site controller that also dispatches the genset and runs islanding is not clearly integral to the PV or BESS. Allocating part of it to them would be an upside position for the adviser to take, not a default.

**Isolation device / point-of-interconnection breaker (`isolation_device`): exclude. Status: V.**
- "Qualified interconnection property" (§48E(b) → §48(a)(8)) covers amounts the taxpayer pays for **utility-side** additions or upgrades to the transmission or distribution system, at or beyond the point of interconnection, whose original use begins with the utility under an interconnection agreement. It applies only to a **qualified facility of ≤ 5 MW AC**, which for this app means solar. It is added to qualified investment but not depreciated by the taxpayer. Our isolation device is **customer-side** islanding equipment, so it does not meet that definition.
- A search snippet suggested a construction-start cut-off for interconnection property under §48E. That is unverified and must be confirmed before any utility-upgrade line is modelled.
- The app has no utility-upgrade line today, so nothing is lost. If one is added, it should be a separate solar-only line, with no MACRS for the customer and a 5 MW AC gate.

**Genset: exclude** (fossil generation is not a §48E qualified facility). This matches the current code.

## Recommended change to `financeAtPrice` (owner: economics-finance-analyst; not applied here)

In `app/src/engine/finance.js`, `financeAtPrice`:

1. Delete the pro-rata block:
   ```js
   if (contingency > 0 && linesTotal > 0) {
     basisTech.solar += contingency * (basisTech.solar / linesTotal);
     basisTech.storage += contingency * (basisTech.storage / linesTotal);
   }
   ```
2. MACRS basis excludes contingency:
   ```js
   const basisNew = linesTotal - 0.5 * itcTotal;   // was: capexTotal - 0.5 * itcTotal
   ```
3. Leave `capexTotal` (year-0 outflow, contingency included) unchanged, and update the JSDoc: "contingency is a cash outflow but excluded from the ITC and MACRS basis (conservative; tax adviser to confirm)".
4. Tests: replace `REG v2.1 contingency is allocated pro rata` (`financeAtPrice.test.js`) with `REG v3 contingency excluded from ITC and MACRS basis`. The test should check that ITC is unchanged by contingency, that `capex_total_usd` rises by the contingency, and that NPV falls by the contingency exactly when the owner is tax-exempt. With contingency 0 the results are identical, so the Tampa default (no contingency), the goldens and the v2.1 acceptance test are unchanged.

Separate item, outside this brief: runFinance and financeAtPrice put **all** lines on 5-year MACRS. Genset, controls and switchgear are probably not 5-year energy property (§168(e)(3)(B)(vi) [S30 M]). Over-applying 5-year MACRS overstates the shield for taxable owners. Flag for the economics analyst and the tax adviser.

## Left to the qualified tax adviser

1. Allocation of the contract price and markup across eligible and ineligible property; whether the price is at fair market value.
2. Whether contingency in the actual contract is a fixed price or an allowance, and the basis treatment of contingency once spent.
3. Integral-part treatment of controller and switchgear functions that serve the PV or BESS (§1.48-14).
4. Interconnection-property eligibility and timing under §48E for any utility upgrade.
5. MACRS class lives for the genset, controls and switchgear; bonus depreciation under OBBBA (OI-5).
6. Elective pay and domestic content for tax-exempt owners (carried item H-1).
