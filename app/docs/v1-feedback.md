# v1 feedback (owner review of the live site, 2026-12-02)

The owner ran the **Tampa outpatient: real public data** sample on https://experts21microgrid.netlify.app, checked the charts and warnings, and downloaded the proposal PDF (24 pages). The main session turned that review into the concrete defects below, citing the PDF page. This is the input for the v1 → v2 round.

## Contradictions and stale statements (fix first)

1. **Solar deadline text contradicts itself** (PDF p. 11).
   - The Incentives paragraph says "No solar deadline banner applies to the inputs entered".
   - The solar claim's caveat, on the same page, states the binding December 31, 2027 placed-in-service deadline.
   - Begin construction is 2027-04-01, after July 4, 2026, so the deadline binds, and the banner sentence must be the binding version.
   - This is a regression of Ruth F-3.
2. **The codes list contradicts the fixed engine** (PDF p. 15).
   - (a) The NEC emergency / NFPA 110 item says the study "may recommend removing an existing generator". Decision D1 (REQ-ENG-16) made sizing always keep it.
   - (b) The NFPA 110 item says the study "does not check the tank against" a Class. Henrik's F-07 check now does, when a Class is entered.
   - (c) The NFPA 855 item says "the study adds a fire-protection cost line only for indoor siting". Ben's F-02 added an outdoor line, and the price table shows "BESS fire protection … $16,500" for this outdoor site (p. 9).
3. **The fire-protection assumption is mislabelled** (PDF p. 20).
   - The assumptions table lists only "BESS fire protection (share of BESS capex, indoor siting) 0.05".
   - The outdoor fraction actually used (0.03) is missing.
4. **Two "costs" without explanation** (PDF p. 2 vs p. 10).
   - The executive summary says "installed cost before incentives: $1,479,475".
   - The price table totals "$1,701,400", which is the same cost plus the 15 % markup.
   - Label the first as the engine cost basis (used for NPV), and the second as the proposed price, and say which one NPV uses.
5. **"Worst start 336 hours" reads as a result, but it's the simulation cap** (PDF p. 6). When survival reaches the 336 h maximum, say "at least 336 hours (the longest outage simulated)".
6. **N-1 survival is hidden when the generator isn't the deciding factor** (PDF pp. 2, 6).
   - The site has a generator, and survival without it is 91.1 %, but the proposal shows only "100 %".
   - Show the N-1 figure whenever a generator exists, not only when `genset_dependent` is true.

## Clutter and repetition (readability)

7. **The screening message appears 2–3 times per page.**
   - The cover has two boxed banners (p. 1).
   - The same sentence is repeated in the executive summary, site, resilience and economics sections.
   - Keep one banner on the cover and one line in Assumptions.
8. **The resilience caveat is repeated 5×** (PDF p. 6): the same 4-sentence caveat under every bullet. Show it once for the section.
9. **"[synthetic]" is appended to every claim** (all pages).
   - The tag is noisy.
   - For the real-data site it's misleading: the load is modelled from NREL public data and the tariff is a real Tampa Electric rate.
   - Show the data tier once, and describe the Tampa site as "modelled (public NREL data)".
10. **"Engineering studies still required." appears as a bare sentence** (PDF pp. 2, 18, 22). On p. 18 it is the whole section body. Use the full list (protection coordination, arc-flash, short-circuit, stability, interconnection impact, structural) once.
11. **"Prepared for" defaults to the site name** (PDF p. 1). Leave it blank or show "not specified" unless the user enters a client.

## Data display errors

12. **The assumptions table loses precision and statuses** (PDF pp. 19–20).
    - "Battery cycle fade per full equivalent cycle: 0" should be 0.000035; the 3-significant-figure formatting rounds it away.
    - "Status: not shown" appears for S35 (H) and S18 (M), because the lookup covers only the sources listed on the Resources page.
13. **CSV upload forces a metered tier.** The Study upload offers only L1/L2. An upload of modelled data (e.g. the ComStock file in `docs/artifacts/real/`) can't be labelled honestly as modelled.
14. **The emissions table has only one row** (PDF p. 13). The "by method" table shows location-based only. Add the avoided (non-baseload) row and the on-site change row, so the table matches its title.
15. **The privacy paragraph is duplicated on the Resources page** (live site).

## Out of scope for v2 (logged, not fixed here)

- Live Q&A and live PVWatts were not exercised in this review.
- Spinning reserve (V2-15) and the other items in `v1-build-report.md` stay in the backlog.
