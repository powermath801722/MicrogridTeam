# How feasibility studies are done by hand today (the process the app replaces)

> This is a reconstructed, typical consultant workflow. It describes the spreadsheet process a small engineering firm or a facilities manager runs today for each site.

1. **Collect data (1–2 weeks).** Email the utility for 12 months of interval data. Usually they get monthly bills instead. They retype bill kWh and peak kW into a spreadsheet tab.
2. **Estimate solar (½ day).** Open the PVWatts website. Type the address, size and tilt. Copy the 12 monthly values into the spreadsheet. Hourly data is rarely used.
3. **Guess the battery (½ day).** A "rule of thumb" sizes the battery to the critical kW × outage hours. Degradation and round-trip losses are usually ignored.
4. **Economics (1 day).** One tab with a 20-year cash flow. The ITC is often hard-coded at 30 % for everything, with no date or FEOC check. Demand savings are a single guessed % of the demand charges.
5. **Resilience (rarely done properly).** "Battery kWh ÷ critical kW = hours of backup" is assumed. Outage timing, SOC at outage start and genset fuel are ignored.
6. **Proposal (1–2 days).** Copy charts into a Word template. Numbers drift between the spreadsheet and the document. Sources aren't cited.
7. **Revisions (repeat 3–6).** Every scenario change (bigger battery, carport, different tariff) means re-running everything by hand.

**Pain points the Studio must fix:** monthly-only data, no hourly dispatch, no outage-timing analysis, no degradation, stale and unconditioned tax-credit assumptions, unverifiable numbers, slow scenario iteration and copy-paste errors between the analysis and the proposal.
