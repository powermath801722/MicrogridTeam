# Step 12 prompts: microgrid and distributed-energy planning

These are the "Paste this into Claude Code" prompts for Step 12 of the course, rewritten for a deeper topic than the course's examples. They are the exact prompts this repository was built with. Use **Opus 5.5 at Medium effort** for every step.

**Topic:** planning behind-the-meter and campus microgrids (solar PV + battery storage + dispatchable generation) for commercial, institutional and critical-facility sites.

**App:** the **Microgrid Feasibility Studio**. It combines course ideas 2, 3 and 4:
- a site questionnaire and load-profile upload, the kind of spreadsheet process an energy consultant runs by hand today;
- an hourly (8,760-hour) sizing and dispatch engine;
- an economics, resilience and emissions dashboard with charts;
- a branded feasibility proposal as a web page and PDF, with pricing rules;
- a cited Q&A over the research corpus.

**Why this goes deeper than the course examples:** it spans power systems, solar resource science, battery electrochemistry and degradation, optimization, finance and tax policy, interconnection codes, fire safety, resilience economics and carbon accounting. Every one of those is quantitative, current and public, so the agents can be checked against real numbers instead of opinions.

**How to read this file.** The prompts below stay pasteable as written. Under each one, a **Provenance** list says which parts are carried over from the course's own Step 12 (**[course]**) and which this project added (**[deeper]**). The full line-by-line map is in [`original-vs-revised.md`](original-vs-revised.md). Steps 3–11 for the same topic are in [`all-step-prompts.md`](all-step-prompts.md).

---

## Step 12A: create the repo and do the deep research (Steps 1–3, adapted)

1. Create a new GitHub repository called `MicrogridTeam` with a README on `main`. Leave it **Public** so it can be submitted.
2. Connect Claude Code (claude.ai/code) to `MicrogridTeam` on `main`, with Opus 5.5 at Medium effort.
3. Attach your own artifacts if you have them: utility bills, a 15-minute or hourly interval-data CSV, a tariff sheet, site notes, a photo of the electrical one-line diagram. If you have none (as in this repo), use real public equivalents rather than invented ones: an NREL ComStock interval profile for your building type and county, and your utility's published rate sheet. Then paste:

```
Conduct deep, exhaustive research for building a production Microgrid Feasibility Studio: a web app that sizes, simulates and prices behind-the-meter and campus microgrids (solar PV + battery storage + backup generation) for commercial, institutional and critical-facility sites, and produces a cited feasibility proposal. Go well beyond surface summaries and cover, with numbers and primary sources:
(1) microgrid definitions and architectures (DOE definition, AC/DC coupling, grid-forming vs grid-following inverters, islanding and black start, IEEE 2030.7/2030.8 controllers);
(2) solar resource and PV performance modeling (NSRDB TMY data, the PVWatts V8 API, transposition, temperature and loss models, degradation, bifacial and tracking);
(3) load profiling and resilience requirements (8,760 interval data, synthetic profiles from ComStock/ResStock, critical-load fractions, outage duration statistics, SAIDI/SAIFI, the LBNL ICE Calculator value of lost load);
(4) battery storage (LFP vs NMC, round-trip efficiency, depth of discharge, cycle and calendar degradation models, augmentation, UL 9540 / UL 9540A 6th ed. / NFPA 855-2026 fire safety);
(5) dispatchable generation and other DERs (diesel/natural-gas fuel curves, minimum loading and wet stacking, EPA Tier 4, fuel storage, wind, CHP, EV/V2G);
(6) sizing and dispatch methods (load-following vs cycle-charging rules, peak shaving and demand-charge management, MILP optimization as in NREL REopt, outage simulation at every hour of the year);
(7) economics and finance (capex benchmarks from the NREL/NLR ATB and BNEF, O&M, LCOE/LCOS, NPV/IRR/payback, MACRS, the 48E ITC after the One Big Beautiful Bill Act including FEOC rules and the July 4, 2026 solar begin-construction deadline, tariffs, demand charges and net-billing);
(8) interconnection, codes and permitting (IEEE 1547-2018/1547.1, UL 1741 SB, NEC 2026 Articles 690/702/705/706/710, FERC Order 2222, state interconnection rules);
(9) emissions accounting (EPA eGRID average rates vs NREL Cambium marginal rates, GHG Protocol Scope 2, generator emissions);
(10) software architecture for a verifiable studio (a deterministic 8,760 engine with golden tests, validation against REopt/SAM/PVWatts, serverless functions that keep API keys private, citation verification, LLM prompt-injection risks).
For every topic include quantitative comparison tables, explicit failure modes (e.g., sizing on monthly bills instead of interval data, ignoring battery degradation, generator minimum load, TMY vs real-weather variability, demand-charge mismatch, tax-credit eligibility errors, unprotected islanding) and primary-source citations with a verification status. Analyze any files I attached and add them under docs/artifacts/. Save one markdown file per topic plus a README index with a synthesis matrix, cross-topic trade-off matrices and a master bibliography (docs/sources.md) inside docs/, and push to main.
```

**Provenance:**
- **[course]** "Repeat steps 1 to 3 with a brand-new repository (for example MyAppTeam)."
- **[course]** "Research your real problem and attach your own documents."
- **[course]** Step 3's "one markdown file per topic plus a README index … push to main".
- **[deeper]** The 10 named research areas with numbers and primary sources.
- **[deeper]** Comparison tables, failure modes and verification status (H/M/V).
- **[deeper]** The master bibliography, synthesis matrix and trade-off matrices.
- **[deeper]** Real public documents when you have none of your own (here: NREL ComStock and the Tampa Electric tariff, `docs/artifacts/real/`).

## Step 12B: build the autonomous software-engineering team

After 12A is on `main`, paste:

```
I am building production software and need an autonomous engineering agent team that both deepens the research evidence base and builds real, verifiable software from docs/. Using the research and reference documents in docs/, define a comprehensive software-engineering roster for the Microgrid Feasibility Studio covering: product management; UX design; systems architecture; energy-systems modeling (PV, load, battery degradation, generator, dispatch); optimization and economics/finance; tariff and incentive analysis; data and schema engineering; frontend and charts/dashboard engineering; proposal/PDF export; backend/API and citation-verification engineering (a cited Q&A over docs/); QA and automated test engineering (golden scenarios, property tests, cross-checks against PVWatts/REopt-style references); security and privacy engineering; codes-and-standards compliance review; release/DevOps engineering on Netlify; and adversarial red-team review of numbers, claims and the app itself. Include an orchestrator agent that runs parallel workstreams and resolves cross-domain trade-offs by an explicit precedence (life safety and code compliance → correctness of the engineering math → financial and tax accuracy → security/privacy → usability → schedule), plus a meta agent that creates or upgrades agents and skills. For every agent: define reusable, shareable skills; create knowledge/<agent-name>/ with a README stating which document types, formats and metadata belong there; assign the right model tier (opus for architecture, engineering-math and financial rigor, codes/safety, security and red-teaming; sonnet for implementation, modeling code, UI, APIs and tests; haiku for fast lookups, routing and schema checks); and give each agent a distinct persona (first name, voice, working style). Read https://code.claude.com/docs/en/sub-agents and https://code.claude.com/docs/en/skills first, build every agent in .claude/agents/ and every skill in .claude/skills/, generate both from a single spec with a validator that must pass, write a comprehensive CLAUDE.md explaining the team, workflows and verification gates, and push everything to main.
```

**Provenance:**
- **[course]** The software-team prompt, kept in substance: "give me the list of agents a professional software team would need", "Include an orchestrator agent that runs the team and a meta agent that can add new agents", "define its skills (skills can be shared), give it a knowledge folder, pick the right model, and give it a personality", "Read the official docs first …", "build every agent in .claude/agents/ and every skill in .claude/skills/, add a CLAUDE.md that explains the team, and push everything to main".
- **[deeper]** Roles that come from the topic: energy modeling, tariff and incentives, codes review, red team.
- **[deeper]** The orchestrator's explicit precedence order.
- **[deeper]** Knowledge-folder READMEs that define the accepted document types.
- **[deeper]** Model tiers with reasons.
- **[deeper]** Generation from a single spec with a validator.

## Step 12C: have the team build version 1

Once the team and CLAUDE.md are on `main`, paste:

```
@agent-orchestrator Have the team build version 1 of the Microgrid Feasibility Studio described in docs/. The product manager writes numbered requirements with acceptance criteria first; the architect picks a simple stack that deploys on Netlify and records the decision; then build in parallel wherever inputs are ready: (a) a deterministic, unit-tested 8,760-hour engine for PV, load, battery (with efficiency and degradation) and generator (with fuel curve and minimum load), using load-following dispatch, demand-charge-aware peak shaving and an outage simulation that starts at every hour of the year; (b) an economics module (capex, O&M, replacements, ITC eligibility by technology and begin-construction date, MACRS, NPV/IRR/payback/LCOE, eGRID emissions); (c) a site questionnaire with CSV interval-data upload and built-in sample sites; (d) a results dashboard with charts; (e) a branded feasibility proposal page with PDF export and pricing rules; (f) a cited Q&A page that answers only from docs/ through a Netlify Function reading ANTHROPIC_API_KEY, so no key ever reaches the browser. QA writes golden-scenario tests and cross-checks the engine against hand calculations and published reference values; security verifies no secrets or private data reach the bundle and adds security headers; the codes reviewer and red team challenge every number and claim the proposal makes. Run the experts and peer reviews in parallel and only wait when one needs another's output. Add a Resources page, linked from the header or footer, listing every library's official documentation, every data source and standard the engine relies on, the GitHub repository and the step-by-step course guide. Add netlify.toml, automated build and test checks, and a README with deploy steps; push everything to main; and tell me what was built, what was verified and what is left for version 2.
```

**Provenance:**
- **[course]** "@agent-orchestrator Have the team build version 1 of the app described in the docs folder."
- **[course]** "The product manager writes the requirements first, the architect picks a simple stack that deploys on Netlify, the developers build it, the QA tester tests every feature, and the security reviewer checks that no API keys or private data are exposed."
- **[course]** "Run the experts in parallel … only wait when one expert needs another's output."
- **[course]** "Add a Resources page … the official documentation for each library, the GitHub repository and the step-by-step guide … header or footer."
- **[course]** "Add a netlify.toml and a README with deploy steps, then push everything to main and tell me what was built and what is left for version 2."
- **[deeper]** The six named modules (a)–(f) with engineering specifics.
- **[deeper]** Golden-scenario and reference cross-check tests.
- **[deeper]** Security headers.
- **[deeper]** The codes reviewer and red team challenging every number.
- **[deeper]** Data sources and standards on the Resources page.
- **[deeper]** Automated build and test checks.
- **[deeper]** "what was verified".

## Step 12D: the assignment and the v1 → v2 round

Instead of a single-screen app, this assignment has four parts:

1. **Deep research and evidence corpus** (`docs/`, `knowledge/`): a multi-topic corpus with quantitative tables, explicit failure modes and primary-source citations with verification status, not generic notes.
2. **A full software team and skill graph** (`.claude/agents/`, `.claude/skills/`, `CLAUDE.md`): an orchestrator, a meta agent and specialist engineering and review agents with shared skills, distinct personas, the right model tiers and per-agent knowledge folders.
3. **Version 1 deployed on Netlify** (`netlify.toml` and a serverless function):
   - It deploys from `main`.
   - A Netlify Function reads `ANTHROPIC_API_KEY` from Netlify's environment variables, so the key is never in the browser bundle.
   - It has a working Resources page linked from the header or footer.
   - Automated build and test checks run before it ships.
4. **The hardening round (v1 → v2):** open the live site, write down the concrete gaps (UI/UX, numbers that look wrong, citation accuracy, edge-case inputs, security headers, test coverage), then paste:

```
@agent-orchestrator Here is my feedback on version 1: [paste specific defects, wrong or unexplained numbers, UX gaps, citation errors, edge cases, and security/performance findings]. Have the relevant engineers, QA, codes reviewer and security/red-team reviewers fix and test each item in parallel where independent, add a regression test for every fixed defect, update documentation, push to main so Netlify redeploys, and summarize what changed from v1 to v2.
```

**Provenance:**
- **[course]** "Work in small rounds. After version 1 is live, open the site, write down what is wrong or missing, and send it back: '@agent-orchestrator Here is my feedback on version 1: ... Have the team fix it, test it, and push to main.' Netlify redeploys on its own."
- **[course]** "Your assignment: pick at least one idea …, build the agent team, have the agents build and deploy version 1, and submit your Netlify link and GitHub repository link."
- **[deeper]** The four-part assignment.
- **[deeper]** The categories of feedback to log.
- **[deeper]** Parallel fixes by the relevant owners.
- **[deeper]** A regression test per defect.
- **[deeper]** Red-team re-review.
- **[deeper]** A v1 → v2 summary.

**Submit:** the public GitHub repository URL and the live Netlify URL.
