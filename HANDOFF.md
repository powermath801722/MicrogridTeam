# Handoff: MicrogridTeam (course Step 12)

Last updated 2026-12-03 (v3.1 pushed). To continue in a new Claude Code chat, paste the prompt in §5.

## 1. Status

| Step | What | Status | Where |
|---|---|---|---|
| 12A | Research corpus: 10 topics, 56 sources with H/M/V status, trade-off matrices, sample site | ✅ | `docs/` |
| 12B | Software-engineering team: 25 agents and 29 skills, generated from one spec with a validator | ✅ | `.claude/`, `knowledge/`, `CLAUDE.md`, `scripts/team/` |
| 12C | Version 1 of the Microgrid Feasibility Studio, built and reviewed by the team | ✅ release gate green | `app/`, `netlify.toml`, `app/docs/v1-build-report.md` |
| 12D | Deploy v1, then the feedback round to v2 | ✅ v1 deployed (public) at https://experts21microgrid.netlify.app. v1 → v2 round done: 15 items fixed and tested, pushed to `main` so Netlify redeploys | `app/docs/v1-feedback.md`, `app/docs/v2-build-report.md`, `app/docs/release-notes.md` (v2.0.0) |

Release gate on `main`, checked on a clean `npm ci`:
- `npm test`: 52 files, 1,212 tests pass (v2).
- `npm run build` passes.
- `npm run check` passes (secret scan and header check).
- `npm audit --omit=dev`: 0 vulnerabilities.
- `python3 scripts/team/validate.py`: PASS.
- Playwright smoke test: 40/40, including 360 px and the PDF print check.

**Added after v1:**
- `course/original-vs-revised.md` maps each line of the course's Step 12 to where it's met, and lists what the deeper version added on top.
- `course/step-12-prompts.md` now marks each part of its prompts **[course]** or **[deeper]**.
- `course/all-step-prompts.md` has deeper microgrid versions of Steps 3–11.
- `docs/artifacts/real/` holds real public data, used as the 4th sample site `tampa-outpatient-real`: NREL ComStock 2018 Tampa outpatient load [S57] and Tampa Electric GSD January 2026 tariff [S58–S59].

## 1b. v2.1 and v3 (2026-12-03)

- **v2.1 pushed (9a138e3):** proposal economics at the proposed price (D-v2-2); `modelled` tier accepted (D-v2-1). See `app/docs/v2-build-report.md` §v2.1.
- **v3 done and pushed (one push):** see `app/docs/v2-build-report.md` §v3. Notes kept below for history:
  - Done in the working tree: Ask-page privacy warning (security F-1); optional NFPA 110 Class field on Study; incentives total and discounted payback at the proposed price in the copy; tax-basis note `app/docs/tax-basis-note.md` (contingency excluded from the ITC/MACRS basis; all conclusions M/V, needs a tax adviser); browser smoke test in CI (`npm run test:e2e`, CI job `e2e`, Chromium cached, artifacts on failure only, 3 days).
  - Still running or to check: spinning reserve in islanded hours (V2-15: new optional assumption `assumptions.genset.spinning_reserve_fraction`, default 0.10 user/V; changes results, so goldens must be re-pinned after reviewing the before/after table); `financeAtPrice` contingency exclusion.
  - Then: run `npm run check`, `npm run test:e2e`, `python3 scripts/team/validate.py`; add a short v3 section to `app/docs/v2-build-report.md` and `app/docs/release-notes.md`; one push.
  - Backlog found in v3: 5-year MACRS applied to genset/controls (overstates the shield for taxable owners); per-technology ITC at the price; utility-side interconnection line.
- **v3.1 pushed:** v3 backlog done (MACRS by class, ITC by technology at price, interconnection line, reserve-only genset output serves load, Study inputs, ADR 0002). See `app/docs/v2-build-report.md` §v3.1 for results, human decisions and what is left.
- **Saving usage:** no extra agents; QA steps run by the main session with commands; short replies.

## 2. Next steps (12D)

1. **Deploy (human only).** Follow the "Deploy to Netlify" steps in `app/README.md`:
   1. Import `powermath801722/MicrogridTeam`. `netlify.toml` fills in every build setting.
   2. Set `ANTHROPIC_API_KEY` (tick "secret"; Functions scope). `ACCESS_CODE` and `NREL_API_KEY` are optional.
   3. Deploy.
   4. Run `curl -sI https://<site>/study` to confirm the security headers.
   5. Ask one Q&A question to check the live Anthropic call. It has only been tested with mocks so far.
2. **Submit** the Netlify URL and https://github.com/powermath801722/MicrogridTeam.
3. **Feedback round (v1 → v2).** Open the live site and note what's wrong, then paste:
   ```
   @agent-orchestrator Here is my feedback on version 1: [...]. Have the relevant engineers, QA, codes reviewer and security/red-team reviewers fix and test each item in parallel where independent, add a regression test for every fixed defect, update documentation, push to main so Netlify redeploys, and summarize what changed from v1 to v2.
   ```
   Netlify redeploys on every push to `main` once the site is linked.
4. **Prioritised v2 backlog:** `app/docs/v1-build-report.md` ("Left for the next version").
   - IRS elective-pay and ATB verification. Allow `www.irs.gov` and `atb.nlr.gov` in the environment's network settings first.
   - Spinning reserve.
   - Real PVWatts profiles.
   - Genset failure Monte Carlo.
   - Local persistence.
5. **Open decisions for a person (H-1 to H-6):** `app/docs/requirements.md` §4. They need a tax adviser, a business owner, a domain owner and a security owner.

## 3. Rules

- Agents in `.claude/agents/` and skills in `.claude/skills/` are **generated**. Edit `scripts/team/spec.py`, run `python3 scripts/team/build.py`, then run `python3 scripts/team/validate.py`, which must print PASS.
- `docs/` and `docs/sources.md` are read-only inputs. Agents report new sources in their reports; they never edit the bibliography.
- **Never deploy to Netlify without the user's explicit go-ahead.**
- **Save Netlify credits:** every push to `main` that touches deployed files triggers a build. Batch a round's changes into one push. `netlify.toml` `ignore` skips the build when a push only changes non-deployed files (`app/docs/`, `app/tests/`, `course/`, `HANDOFF.md`, `README.md`, `.claude/`, `knowledge/`, `scripts/`, `docs/artifacts/`).
- Every fixed defect gets a regression test. The golden hash pins in `app/tests/golden/` are re-pinned only by QA, after checking that the change was intended.

## 4. Environment notes (claude.ai/code cloud sessions)

- `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=1`, so the orchestrator runs in DISPATCH-REQUIRED mode (see `CLAUDE.md`). `claude --agent orchestrator` avoids this.
- If this repo is opened alongside Experts21, the name `orchestrator` can resolve to Experts21's agent. **Open this repo on its own.**
- There's no `ANTHROPIC_API_KEY` in the container, so function tests mock `fetch`.
- `irs.gov` and `atb.nlr.gov` are not reachable from the default network policy.

## 5. Prompt for a new chat

Start a new Claude Code session on claude.ai/code with **only** `powermath801722/MicrogridTeam` selected (not Experts21, so `orchestrator` resolves to Maya). Then paste:

> Read `HANDOFF.md` and `CLAUDE.md` in powermath801722/MicrogridTeam (branch `main`). v1, v2, v2.1, v3 and v3.1 are built, tested and pushed; the live site is https://experts21microgrid.netlify.app. Read `app/docs/v2-build-report.md` (sections v2.1, v3 and v3.1) for what was done and what is left. Ask me what to work on next. Rules: one push to `main` per round so Netlify builds once; save usage (no extra agents, run QA checks with commands, short replies); never deploy yourself; agents and skills are generated from `scripts/team/spec.py`.
