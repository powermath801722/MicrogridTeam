"""Validate the MicrogridTeam agent/skill wiring. Must print PASS before any commit.

    python3 scripts/team/validate.py
"""
import glob
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
sys.path.insert(0, HERE)
import spec  # noqa: E402

errors = []
err = errors.append
SKILLS = {s[0] for s in spec.SKILLS}
SLUGS = [a["slug"] for a in spec.ALL_AGENTS]
SPECIALISTS = [a for a in spec.ALL_AGENTS if a["kind"] in ("builder", "reviewer", "lookup")]


def frontmatter(path):
    t = open(path, encoding="utf-8").read()
    m = re.match(r"^---\n(.*?)\n---\n(.*)$", t, re.S)
    if not m:
        err(f"{path}: no frontmatter")
        return {}, ""
    fm, cur = {}, None
    for line in m.group(1).splitlines():
        if line.startswith("  - ") and cur:
            if not isinstance(fm.get(cur), list):
                fm[cur] = []
            fm[cur].append(line[4:].strip())
        elif ":" in line:
            cur, v = line.split(":", 1)
            fm[cur] = v.strip()
    return fm, m.group(2)


# counts and naming
if not 15 <= len(spec.ALL_AGENTS) <= 60:
    err(f"agent count {len(spec.ALL_AGENTS)} outside 15–60")
if len(set(SLUGS)) != len(SLUGS):
    err("duplicate agent slugs")
for s in SLUGS + list(SKILLS):
    if not re.fullmatch(r"[a-z][a-z0-9-]{1,63}", s):
        err(f"bad name: {s}")
names = [a["persona"][0] for a in spec.ALL_AGENTS]
if len(set(names)) != len(names):
    err("persona first names must be distinct")
codes = [a["code"] for a in spec.ALL_AGENTS]
if len(set(codes)) != len(codes):
    err("duplicate agent codes")

# skill wiring
used = set()
for a in spec.ALL_AGENTS:
    if a["model"] not in ("opus", "sonnet", "haiku"):
        err(f"{a['slug']}: model must be opus/sonnet/haiku")
    for s in a["skills"]:
        if s not in SKILLS:
            err(f"{a['slug']}: unknown skill {s}")
        used.add(s)
    if a["domain"] not in spec.KNOWLEDGE or len(spec.KNOWLEDGE[a["domain"]]) < 3:
        err(f"{a['slug']}: domain needs ≥3 knowledge document types")
    for p in a["owns"]:
        if p.startswith("docs/") or p.startswith("knowledge/"):
            err(f"{a['slug']}: may not own {p} (read-only inputs)")
for s in SKILLS - used:
    err(f"skill {s} is not used by any agent")

# generated files on disk
r = subprocess.run([sys.executable, os.path.join(HERE, "build.py"), "--check"], capture_output=True, text=True)
if r.returncode:
    err("generated files out of date; run build.py: " + r.stdout.strip())

agent_files = sorted(glob.glob(os.path.join(ROOT, ".claude", "agents", "*.md")))
if {os.path.basename(p)[:-3] for p in agent_files} != set(SLUGS):
    err(".claude/agents/ does not match the spec (extra or missing files)")
skill_dirs = {os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(ROOT, ".claude", "skills", "*", "SKILL.md"))}
if skill_dirs != SKILLS:
    err(".claude/skills/ does not match the spec")

for p in agent_files:
    fm, body = frontmatter(p)
    slug = os.path.basename(p)[:-3]
    a = next((x for x in spec.ALL_AGENTS if x["slug"] == slug), None)
    if not a:
        continue
    for k in ("name", "description", "model", "tools"):
        if k not in fm:
            err(f"{slug}: missing {k}")
    if fm.get("name") != slug:
        err(f"{slug}: name mismatch")
    if fm.get("model") != a["model"]:
        err(f"{slug}: model mismatch")
    tools = fm.get("tools", "")
    if "Skill" in re.findall(r"\b\w+\b", tools):
        err(f"{slug}: no agent may have the Skill tool")
    if a["kind"] != "orchestrator" and "Agent" in tools:
        err(f"{slug}: only the orchestrator may have the Agent tool")
    if a["kind"] in ("reviewer", "lookup") and re.search(r"\b(Edit|Write)\b", tools):
        err(f"{slug}: reviewers and lookups must be read-only")
    if a["kind"] != "meta" and fm.get("omitClaudeMd") != "true":
        err(f"{slug}: specialists and orchestrator must set omitClaudeMd: true")
    if "Step 0: read your knowledge folder" not in body:
        err(f"{slug}: missing knowledge-first Step 0")
    if f"You are **{a['persona'][0]}**" not in body:
        err(f"{slug}: missing persona")
    if a["kind"] == "orchestrator":
        allow = re.search(r"Agent\(([^)]*)\)", tools)
        got = set(x.strip() for x in allow.group(1).split(",")) if allow else set()
        want = {s["slug"] for s in SPECIALISTS} | {"meta-agent"}
        if got != want:
            err(f"orchestrator allowlist mismatch: missing {want - got}, extra {got - want}")
        if "DISPATCH-REQUIRED" not in body:
            err("orchestrator lacks the DISPATCH-REQUIRED fallback")

for p in glob.glob(os.path.join(ROOT, ".claude", "skills", "*", "SKILL.md")):
    fm, _ = frontmatter(p)
    if fm.get("name") != os.path.basename(os.path.dirname(p)):
        err(f"{p}: skill name mismatch")
    if not fm.get("description"):
        err(f"{p}: skill needs a description")
    if "disable-model-invocation" in fm:
        err(f"{p}: disable-model-invocation would block preloading")

for slug in SLUGS:
    for f in ("README.md", "INDEX.md"):
        if not os.path.exists(os.path.join(ROOT, "knowledge", slug, f)):
            err(f"knowledge/{slug}/{f} missing")

src = os.path.join(ROOT, "docs", "sources.md")
if not os.path.exists(src):
    err("docs/sources.md missing")

if errors:
    print("FAIL")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print(f"PASS: {len(spec.ALL_AGENTS)} agents ({len(SPECIALISTS)} specialists + orchestrator + meta), "
      f"{len(SKILLS)} skills, all checks")
