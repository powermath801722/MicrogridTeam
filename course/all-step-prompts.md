# Steps 3–11 prompts: microgrid planning (the "expert counsel" track)

The course's Steps 1–11 build an **advisory** team: a roster of consultants who answer questions, deployed as a chat website. Step 12 then builds a **software** team. These are deeper versions of every Steps 3–11 "Paste this into Claude Code" prompt for the same microgrid topic. Step 12 is in [`step-12-prompts.md`](step-12-prompts.md).

- **Steps 1–2 are unchanged.** Create the repository; connect Claude Code with Opus 5.5 at Medium effort.
- **Each prompt has a Provenance list.** **[course]** marks what is carried over from the course's own prompt for that step; **[deeper]** marks what this version adds.
- **Use your own repo's agent names.** Where a prompt names an agent (e.g. `@agent-tariff-incentive-strategist`), replace it with the exact name your Step 5 run generated.

---

## Step 3: give your experts context (research the topic)

```
Conduct deep, exhaustive research on planning and financing behind-the-meter and campus microgrids (solar PV + battery storage + backup generation) for commercial, institutional and critical-facility sites such as clinics, schools and water plants. Go well beyond high-level summaries and investigate, with numbers and primary sources: microgrid architectures and controls (DOE definition, AC/DC coupling, grid-forming vs grid-following inverters, islanding and black start, IEEE 2030.7/2030.8); solar resource and PV modelling (NSRDB TMY, PVWatts V8, loss and temperature models, degradation); load profiles and resilience (interval data vs monthly bills, NREL ComStock/ResStock, critical-load fractions, SAIDI/SAIFI and major-event days, outage-at-every-hour simulation, the LBNL ICE Calculator value of lost load); battery storage (LFP vs NMC, round-trip efficiency, cycle and calendar degradation, augmentation, UL 9540/9540A and NFPA 855-2026); generators (fuel curves, minimum load and wet stacking, NSPS IIII emergency run-hour limits, NFPA 110 classes, fail-to-start reliability); economics (ATB and BNEF capex, O&M, NPV/IRR/LCOE, MACRS, the 48E ITC after the One Big Beautiful Bill Act including FEOC and the July 4, 2026 solar begin-construction deadline, elective pay for tax-exempt owners, tariffs, demand charges, net metering vs net billing); interconnection and codes (IEEE 1547-2018/1547.1, UL 1741 SB, NEC 2026 Articles 690/702/705/706/710, FERC Order 2222, utility queues); and emissions (eGRID average vs Cambium marginal, GHG Protocol Scope 2, generator combustion). For every topic include quantitative comparison tables, explicit failure modes and source citations with a verification status (H primary / M secondary / V unverified). If I have no site documents, use real public ones (an NREL ComStock profile for my building type and county, my utility's published rate sheet) and say so. Write one markdown file per topic plus a README index with a synthesis matrix, cross-topic trade-off matrices and a master bibliography inside docs/, and push everything to main.
```

**Provenance:**
- **[course]** "do some research on …", "Put the results … inside a docs folder (one markdown file per topic plus a README index)", "push … to main", "This is context for a team of expert agents".
- **[deeper]** The 8 research areas with current law and codes.
- **[deeper]** Quantitative tables, failure modes and H/M/V verification.
- **[deeper]** Real public documents instead of invented ones.
- **[deeper]** The synthesis and trade-off matrices.

## Step 4: ask who should be on your expert team

```
Act as a principal microgrid developer and owner's engineer advising a hospital system, a school district and a water utility on whether to build microgrids. Using the research in docs/, design a comprehensive roster of expert advisors across power-systems and protection engineering, solar resource assessment, energy storage and battery safety, generators and fuel logistics, resilience and emergency management, load and building-energy analysis, project finance and tax credits, utility tariffs and rate design, interconnection and codes (electrical, fire, air permits), emissions and sustainability reporting, procurement and EPC contracting, community and public-sector funding, and red-team review (a skeptical investor, a fire marshal and an auditor who recomputes every number). For each role give a one-line job description grounded in docs/. Then define the reusable skills these advisors need (for example "size a battery for a 72-hour critical load", "check 48E ITC eligibility by date", "compute a demand-charge bill", "review NFPA 855 siting"), show which advisors share each skill in a matrix, save the roster and matrix to docs/expert-roster.md, and push to main.
```

**Provenance:**
- **[course]** "If I were a consultant on this project and I wanted to surround myself with experts … give me a list of all of the experts", "one-line job description", "define the skills those agents will need … one skill can be shared … show which agents use each skill", "Save … to docs/expert-roster.md and push".
- **[deeper]** Real stakeholder types to advise.
- **[deeper]** Domain-specific roles, including three red-team personas.
- **[deeper]** Skill examples tied to the research.

## Step 5: build the agents and skills

```
Read the official Claude Code documentation on subagents (https://code.claude.com/docs/en/sub-agents) and skills (https://code.claude.com/docs/en/skills). Using docs/expert-roster.md and the research in docs/, build every advisor as a project subagent in .claude/agents/ and every skill as a project skill in .claude/skills/<skill-name>/SKILL.md, wiring each agent strictly to its assigned skills (preloaded through the skills: frontmatter; no agent gets the Skill tool). Build an orchestrator agent that routes each question to the minimal set of advisors plus one red-team challenger, runs them in parallel, and merges their answers by an explicit precedence (life safety and code compliance → engineering correctness → financial and tax accuracy → owner's risk appetite → cost → schedule), keeping dissent visible. Build a meta agent that creates and refines agents and skills. Generate all agent files from one spec file with a validator that must pass, make red-team agents read-only, target 20 to 35 agents, write a CLAUDE.md that explains the team and the routing rule, verify that the orchestrator really delegates, and push everything to main.
```

**Provenance:**
- **[course]** "Read the official Claude Code documentation on subagents … and skills …", "build every agent … as a project subagent in .claude/agents/", "every skill as a project skill in .claude/skills/<skill-name>/SKILL.md, wiring each agent to the skills it uses", "an orchestrator agent … returns one combined answer", "a meta agent that can create new agents and skills", "Aim for 10 to 50 agents", "Add a CLAUDE.md", "Push everything to main".
- **[deeper]** Strict preloaded skill wiring.
- **[deeper]** The precedence order and dissent handling.
- **[deeper]** Spec-plus-validator generation.
- **[deeper]** Read-only red team.
- **[deeper]** A delegation check.

## Step 6: get prompts that make the experts work together

```
Create docs/how-to-talk-to-your-experts.md with five high-leverage questions that force cross-disciplinary trade-offs through the orchestrator. For example:
1. Should a 40,000 sq ft Tampa clinic on Tampa Electric's GSD rate add 400 kW of solar and a 1 MWh battery, keep its 2009 diesel generator, or both? Weigh hurricane resilience, NPV, the ITC deadlines and NFPA 855 siting.
2. Can a school district on net billing justify storage on demand charges alone, and what does a 72-hour shelter requirement add?
3. Which tax-credit, FEOC and elective-pay risks would sink a tax-exempt water utility's 2027 project?
4. Does a single generator make a "100 % resilient" claim honest?
5. Where would a fire marshal reject the battery siting?
Also document the exact syntax for asking one advisor with @ and the whole team through the orchestrator, and push to main.
```

**Provenance:**
- **[course]** "Give me three or four example prompts I can use that would trigger several of these agents to work together … through the orchestrator", "how to ask one specific agent … and how to ask the whole team", "Save them to docs/how-to-talk-to-your-experts.md and push".
- **[deeper]** Five concrete, number-bearing trade-off questions drawn from the research and the real Tampa data.

## Step 7: give every agent a knowledge folder, a brain and a personality

```
Create a knowledge folder for every agent at knowledge/<agent-name>/ with a README.md that lists the exact document types it accepts:
- interval data, utility bills and tariff sheets for the load and tariff advisors;
- datasheets, UL listings and vendor quotes for the battery and generator advisors;
- IRS notices and adviser memos for the tax advisor;
- AHJ letters and code-section summaries for the codes advisor.
Each README also lists the formats, the required metadata (title, source, date, H/M/V status, reviewer) and the curation rules (no personal data or account numbers, no licensed full-text standards, supersede rather than overwrite).
Make every agent read its folder before answering and name the files it used. Set each agent's model in its frontmatter:
- opus for engineering, protection, tax, code and safety judgment and for the red team;
- sonnet for analysis and synthesis;
- haiku for fast lookups.
Document every choice and a distinct persona (first name, voice, working style) in docs/agent-brains.md, then push to main.
```

**Provenance:**
- **[course]** "Create a knowledge folder for each agent (knowledge/<agent-name>/ with a short README …)", "always reads its knowledge folder before answering", "pick the right brain … opus … sonnet … haiku … explain the choice in a table in docs/agent-brains.md", "a distinct personality: a first name, a voice, and a working style", "Push everything to main".
- **[deeper]** Document types for each folder.
- **[deeper]** Required metadata and curation rules.
- **[deeper]** File citation in every answer.
- **[deeper]** Brain assignment tied to the kind of judgment each agent makes.

## Step 8: test an agent with your own documents

Upload a real public document to one advisor's knowledge folder: for example Tampa Electric's January 2026 C&I rate insert (`docs/artifacts/real/`), uploaded to the tariff advisor's folder. Then paste:

```
First pull the latest from main. I added Tampa Electric's January 2026 GSD rate sheet to the knowledge folder for the tariff advisor. @agent-tariff-incentive-strategist Using that document and docs/, compute the monthly demand and energy charges for a clinic with a 227 kW peak and 66,000 kWh per month, estimate how much a battery that shaves 60 kW per month could save, say which clauses can't be avoided, and list the exact files you used.
```

**Provenance:**
- **[course]** Uploading a document via "Add file → Upload files" and committing to main; "First pull the latest from main. I added a document to the knowledge folder for the … @agent-… Using that document, … Tell me which documents you used."
- **[deeper]** A real public rate sheet.
- **[deeper]** A calculation the answer can be checked against.

## Step 9: take one agent into your Claude account (optional)

```
Package the tariff and incentive advisor ([FirstName], from docs/agent-brains.md) as a standalone Claude skill I can upload under Customize > Skills: a folder named [firstname]-[agent-slug] with a SKILL.md (valid name and description frontmatter) containing [FirstName]'s persona, instructions, assigned skills, knowledge files and the docs/ research they rely on (07 economics and incentives, 03 load profiles, the master bibliography). First scan everything you bundle for personal data, account numbers and keys, and remove them. Zip it as exports/[firstname]-[agent-slug].zip, test loading it from a clean empty folder to prove there are no broken paths, and push to main.
```

**Provenance:**
- **[course]** "Package the … agent (…) as a standalone Claude skill I can upload … under Customize > Skills: a folder named … with a SKILL.md (name and description in the frontmatter) that contains … personality, instructions, … skills, and … knowledge files plus the research … Zip it as exports/….zip and push it to main".
- **[deeper]** A privacy scan before bundling.
- **[deeper]** A clean-folder load test.

## Step 10: call your agent from code with the Claude Agent SDK (optional)

```
Using the Claude Agent SDK documentation (https://code.claude.com/docs/en/agent-sdk/overview and https://code.claude.com/docs/en/agent-sdk/subagents), build a Node.js script in sdk/ask-tariff-advisor.mjs that loads the tariff and incentive advisor from .claude/agents/ with its knowledge folder, asks a question passed on the command line, and prints the answer with the files it used. Add a zero-spend --check mode that verifies the agent, its skills and knowledge load without any API call, plus a --budget cap. Include a README with install, ANTHROPIC_API_KEY setup, the --check command and examples. Run --check here (and a live question only if a key is available), report what passed, and push to main.
```

**Provenance:**
- **[course]** "Using the Claude Agent SDK documentation …, build a small Node.js script in sdk/ that loads … from .claude/agents/ together with … knowledge folder, asks … a question passed on the command line, and prints … answer. Include a README with the exact commands to install, set ANTHROPIC_API_KEY, and run it. Test it here if an API key is available; if not, test that it loads the agent correctly … Push to main."
- **[deeper]** A zero-spend --check mode.
- **[deeper]** A budget cap.
- **[deeper]** Files-used output.

## Step 11: build the web app and deploy it on Netlify

```
Build a React web app in web/ for consulting the microgrid advisors.
- Include a sidebar with every advisor's name, role, persona and model tier, and a chat with one advisor.
- Include an "Ask the whole team" mode that shows the orchestrator's routing, each advisor's report and a structured answer: recommendation, trade-offs with the precedence rule applied, risks, next steps and open questions. Numbers must come from the advisors' reports, not be made up in the UI.
- Load agents, personas, tiers and knowledge-folder manifests from the repo at build time.
- Route every Anthropic call through a Netlify Function that reads ANTHROPIC_API_KEY, so no key reaches the browser. Add an optional ACCESS_CODE gate and a per-IP rate limit.
- Add a root netlify.toml with security headers and a README with step-by-step deploy instructions.
- Test that it builds, with mocked function tests that cost nothing, then push everything to main.
```

**Provenance:**
- **[course]** "Build a React web app in a folder called web/ that lets me talk to my experts: a sidebar listing every agent with its name, personality and model, a chat window, and an 'Ask the whole team' option that routes the question through the orchestrator. Read the agents and their knowledge folders from this repo at build time. The Claude API call must run in a Netlify Function … ANTHROPIC_API_KEY …. Add a netlify.toml at the root … and a README with step-by-step deploy instructions. Test that it builds, then push everything to main."
- **[deeper]** A structured team answer with precedence.
- **[deeper]** An access gate and rate limit.
- **[deeper]** Security headers.
- **[deeper]** Zero-spend function tests.

**Deploy (unchanged from the course):** Netlify → Add new project → Import from GitHub → set `ANTHROPIC_API_KEY` (tick "Contains secret values") → Deploy.
