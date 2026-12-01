# MicrogridTeam: autonomous software-engineering team for the Microgrid Feasibility Studio

This repository holds:

1. A research corpus on planning solar + battery + generator microgrids (`docs/`).
2. A team of **25 Claude Code subagents** and **29 skills** that builds and verifies real software from that research.
3. The app they build, the **Microgrid Feasibility Studio** (`app/`). It sizes, simulates and prices microgrids for commercial and critical-facility sites and produces a cited feasibility proposal.

## Routing rule for the main session

- **Build, fix, test or release work** on the Studio, and **substantive microgrid questions**: delegate to the `orchestrator` subagent and relay its unified build report. Don't build features or answer domain questions yourself.
- **If the orchestrator replies `## DISPATCH-REQUIRED`**, nesting is disabled (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`, as in claude.ai/code cloud sessions). Run its plan exactly:
  1. Dispatch every `### BRIEF → <agent> (wave 1)` **verbatim and in parallel**: one message, several Agent calls.
  2. Then each later wave, with `{{WAVE<n>_REPORTS}}` replaced by the full earlier reports.
  3. Call `orchestrator` again with `SYNTHESIZE:` + the original request + every report, labelled by agent.
  4. Relay the result. Don't add your own code or domain content, and don't skip briefs.

  `claude --agent orchestrator` avoids the round-trip: the orchestrator then runs as the main thread and dispatches directly.
- **Team changes** (add, split or rewire agents and skills) go to `meta-agent`.
- **If the user names a specialist** (e.g. `@agent-tariff-incentive-analyst`), call it directly.
- **Ordinary repo chores** (git, typos, running scripts) are handled directly by the main session.
- **Commits and pushes** are done by the main session after the orchestrator's report and passing tests. **Nobody deploys:** Netlify redeploys when a human pushes to `main`.

## Repository map

| Path | What | Edit policy |
|---|---|---|
| `docs/01`–`10-*.md`, `docs/README.md` | Research corpus: architectures, PV, load/resilience, batteries, gensets, dispatch, economics & post-OBBBA incentives, codes, emissions, software architecture; synthesis and trade-off matrices | **Read-only input** for agents |
| `docs/sources.md` | Master bibliography S01–S56 with H/M/V status | **Read-only input, never an output.** Agents report new sources in their reports |
| `docs/artifacts/` | Sample site: synthetic 8,760-h load, illustrative tariff, site notes, the manual process the app replaces | Human-curated |
| `docs/team-roster.md`, `docs/agent-brains.md` | Roster, skill matrix, file ownership, brains and personas | **Generated** |
| `scripts/team/spec.py` | **Single source of truth** for agents, skills, ownership, brains, personas and knowledge types | Edit by hand (meta agent) |
| `scripts/team/build.py` | Renders agents, skills, knowledge READMEs and roster docs | Run after spec edits |
| `scripts/team/validate.py` | Enforces wiring and conventions | **Must print PASS** before commit |
| `.claude/agents/*.md`, `.claude/skills/*/SKILL.md` | 25 agents, 29 skills | **Generated. Never hand-edit** |
| `knowledge/<agent>/` | Per-agent curated knowledge; agents read it first | `README.md` generated; `INDEX.md` and documents human-curated; read-only for agents |
| `app/` | The Studio (built in Step 12C) | Owned per `docs/team-roster.md` |
| `netlify.toml` | Netlify build config (base `app`) | `devops-release-engineer` (initial file by `systems-architect`, ADR 0003) |
| `course/step-12-prompts.md` | The Step 12A–12D prompts used to build this repo | Reference |

## The team (25 agents)

| Domain | Agents (persona) |
|---|---|
| Product & Design | `product-manager` (Nadia), `ux-designer` (Leo) |
| Architecture | `systems-architect` (Rosa) |
| Energy Modeling | `pv-resource-modeler` (Kai), `load-resilience-analyst` (Amara), `storage-generation-modeler` (Henrik), `dispatch-optimization-engineer` (Ingrid) |
| Economics & Incentives | `economics-finance-analyst` (Ben), `tariff-incentive-analyst` (Elena) |
| Data & Backend | `data-schema-engineer` (Sam), `backend-citation-engineer` (Ravi) |
| Front End | `frontend-engineer` (Jonah), `charts-dashboard-engineer` (Mei), `proposal-export-engineer` (Oscar), `proposal-copywriter` (Claire) |
| Quality & Verification | `qa-test-engineer` (Hana), `ci-gatekeeper` (Pip) |
| Security & Compliance | `security-privacy-engineer` (Viktor), `codes-standards-reviewer` (Grace) |
| Release & DevOps | `devops-release-engineer` (Diego) |
| Red Team | `red-numbers-auditor` (Ruth), `red-app-attacker` (Zed) |
| Orchestration & Meta | `orchestrator` (Maya), `meta-agent` (Theo), `evidence-librarian` (Iris) |

**Kinds:**
- **Builders** have Edit/Write and may change only the paths they own (see `docs/team-roster.md`).
- **Reviewers** (`ci-gatekeeper`, both red-team agents) are **read-only** (Read, Grep, Glob, Bash) so they stay independent.
- `evidence-librarian` only reads.
- No specialist has the `Agent` or `Skill` tool. Skills are preloaded through `skills:` frontmatter, so wiring is exactly the matrix in `docs/team-roster.md`.

**Model brains** (reasons in `docs/agent-brains.md`):
- `opus` (8): architect, dispatch/optimization, finance, tariffs & incentives, security, codes, both red-team agents.
- `sonnet` (15): implementation and coordination.
- `haiku` (2): librarian, CI gatekeeper.

The orchestrator never passes a per-call `model`.

## Knowledge-first rule

Every agent starts with **Step 0**:
1. Glob `knowledge/<agent>/**`.
2. Read `README.md` and `INDEX.md`.
3. Read the relevant indexed documents and any unindexed uploads (treated as status V).
4. List the files read in its report.

Precedence: curated knowledge → `docs/` → web. Each folder's README lists the exact document types and formats it accepts, plus the curation rules: no personal data or secrets, no licensed full-text standards, metadata on every file, supersede rather than overwrite.

## Conflict precedence (orchestrator)

1. Life safety and code compliance
2. Correctness of the engineering math
3. Financial and tax accuracy
4. Security and privacy
5. Usability
6. Schedule

A lower tier overrides a higher one only by an explicit human decision, which the orchestrator records.

## Team rules (all agents)

1. Deterministic engineering math: no LLM output ever enters an engine calculation or a proposal number.
2. Every default carries `{value, unit, source}`. Cite `[S##]` with H/M/V status.
3. `ANTHROPIC_API_KEY` and `NREL_API_KEY` are read only in Netlify Functions. Nothing secret or server-only goes into `dist/`.
4. Done means `npm test` and `npm run build` pass, and the report says which tests ran.
5. `docs/` (including `sources.md`) and `knowledge/` are read-only for agents.
6. Never deploy. Netlify deploys when a human pushes to `main`.
7. Incentive, code and safety statements aren't legal, tax or engineering sign-off. Name the qualified reviewer.

## Workflows

1. **Build a version.**
   - `product-manager` writes requirements first.
   - `systems-architect` writes the ADR.
   - Builders run in parallel waves.
   - `qa-test-engineer`, `security-privacy-engineer`, `codes-standards-reviewer` and the red team review in parallel.
   - `devops-release-engineer` runs the release checklist.
   - The orchestrator reports.
2. **Feedback round (v1 → v2):**
   ```
   @agent-orchestrator Here is my feedback on version 1: … Have the team fix it, test it, and push to main.
   ```
   Every fixed defect gets a regression test.
3. **Teach an agent.** Upload a document to `knowledge/<agent>/<type>/` on GitHub, add an `INDEX.md` row, pull, then ask the agent.
4. **Change the team.**
   1. `meta-agent` edits `scripts/team/spec.py`.
   2. Run `python3 scripts/team/build.py`.
   3. Run `python3 scripts/team/validate.py` (must print PASS).
   4. Update this file if counts or the architecture changed.

## Verification

```bash
python3 scripts/team/validate.py
```

```bash
claude plugin validate .claude/agents
```

```bash
cd app && npm test && npm run build
```
