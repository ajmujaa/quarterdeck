#!/bin/bash
# The shared team (team/), the feed behind it (fleet-hook labels, background agents) and GET /api/team (bin/team.py). No model, no network, a throwaway data folder.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/config" "$T/state/fleet-events"; : > "$T/.quarterdeck-home"
QUARTERDECK_HOME="$T" T="$T" ROOT="$ROOT" python3 - <<'PY'
import json, os, pathlib, re, subprocess, sys, time
R, T = pathlib.Path(os.environ["ROOT"]), pathlib.Path(os.environ["T"])
sys.path.insert(0, str(R / "bin"))
import fleetview as fv, team, projagents
bad = 0
def ck(label, cond, got=""):
    global bad; bad += not cond; print(("  ok    " if cond else "  FAIL  ") + label + ("" if cond else f": {str(got)[:400]}"))

# ---- the nine agents
ag = {a["name"]: a for a in projagents.agents_in(R / "team" / "agents")}
ck("nine agents, each with a description, and each in one group on the page", len(ag) == 9 and all(a["description"] for a in ag.values()) and [a["key"] for a in team.roster()] == [k for _, ks in team.GROUPS for k in ks] and len(team.roster()) == 9, sorted(ag))
ck("the agents that only read have no edit tool, and the one that writes deployment files has no shell",
   all(not {"Edit", "Write"} & set(ag[k]["tools"]) and ag[k]["tools"] for k in ("router", "reviewer", "security")) and "Bash" not in ag["infrastructure"]["tools"] and "Bash" not in ag["router"]["tools"]
   and "disallowedTools: Edit, Write" in (R / "team/agents/screen-reviewer.md").read_text(), {k: v["tools"] for k, v in ag.items()})
run = (R / "team/skills/run/SKILL.md").read_text()
ck("every agent the run instructions name exists", set(re.findall(r"`team:([a-z-]+)`", run)) == set(ag), set(re.findall(r"`team:([a-z-]+)`", run)) ^ set(ag))
mk = json.loads((R / ".claude-plugin/marketplace.json").read_text()); pl = json.loads((R / "team/.claude-plugin/plugin.json").read_text())
ck("the page's install name is the plugin's and the marketplace's own", team.PLUGIN == f"{pl['name']}@{mk['name']}" and (R / mk["plugins"][0]["source"] / ".claude-plugin/plugin.json").is_file())

# ---- the hook, through the real script
def repo(name, own=False):
    p = T / name; (p / ".claude").mkdir(parents=True); subprocess.run(["git", "init", "-q", str(p)], check=True)
    if own: (p / ".claude/agents").mkdir(); (p / ".claude/agents/critic.md").write_text("---\nname: critic\ndescription: Reviews.\n---\n")
    return p
shop, app, solo = repo("shop"), repo("shop-app"), repo("solo", True)
(T / "config/projects.json").write_text(json.dumps({"shop": {"path": str(shop), "summary": "The web shop"}, "shop-app": {"path": str(app), "summary": "The phone app of shop"}, "solo": {"path": str(solo)}}))
def hook(name, cwd=shop, sess="s1", **kw):
    r = subprocess.run(["bash", str(R / "bin/fleet-hook.sh")], input=json.dumps({"hook_event_name": name, "session_id": sess, "cwd": str(cwd), "prompt": "SECRET", **kw}), capture_output=True, text=True)
    return r.returncode
task = lambda kind, label: {"tool_name": "Agent", "tool_input": {"description": label, "subagent_type": kind, "prompt": "SECRET prompt"}}
hook("UserPromptSubmit"); hook("PreToolUse", **task("team:reviewer", "Review the\nsign-in change " + "x" * 100)); hook("SubagentStart", agent_type="team:reviewer", agent_id="a1")
hook("PreToolUse", tool_name="Bash", tool_input={"command": "SECRET", "description": "SECRET label"}); hook("PreToolUse", tool_name="Agent", tool_input="not an object")
txt = (T / "state/fleet-events/shop.jsonl").read_text(); ev = [json.loads(x) for x in txt.splitlines()]
ck("hook: an agent's label is kept, on one line and cut at 80, and nothing of its prompt or of another tool", [e["event"] for e in ev] == ["prompt", "agent_task", "agent_start"] and ev[1]["task"].startswith("Review the sign-in change x")
   and len(ev[1]["task"]) == 80 and ev[1]["agent"] == "team:reviewer" and "SECRET" not in txt, txt)
hook("Stop")
s = fv.build_sessions(fv.read_events("shop"))[0]
ck("feed: an agent still running when the turn ends is still working, with its label", s["state"] == "working" and s["runs"][0]["running"] and s["runs"][0]["task"].startswith("Review the sign-in"), s)
hook("SubagentStop", agent_type="team:reviewer", agent_id="a1")
s = fv.build_sessions(fv.read_events("shop"))[0]
ck("feed: its own stop ends it, and then the session waits for you", s["state"] == "idle" and not s["runs"][0]["running"], s)
N = time.time()
E = lambda ago, event, **k: {"t": N - ago, "event": event, "session": "z1", "worktree": "w", "branch": "b", "agent": "", "aid": "", **k}
s = fv.build_sessions([E(50, "prompt"), E(40, "agent_start", agent="a", aid="1"), E(39.9, "agent_task", agent="a", task="late"), E(30, "agent_task", agent="b", task="for b"), E(29, "agent_start", agent="a", aid="2"), E(28, "agent_start", agent="b", aid="3")], N)[0]
ck("feed: a label that lands just after its start still finds it, and a label never goes to another agent", {r["agent"] + str(r["started_ago"]): r["task"] for r in s["runs"]} == {"a40": "late", "a29": "", "b28": "for b"}, s["runs"])
s = fv.build_sessions([E(50, "prompt"), E(40, "agent_start", agent="a"), E(30, "stop")], N)[0]
ck("feed: an agent with no id still ends with the turn, as before", s["state"] == "idle" and not s["runs"][0]["running"], s)

def state(*ev):
    x = fv.build_sessions(list(ev), N)[0]; return x["state"], [(r["agent"], r["running"], r["lost"], r["task"]) for r in x["runs"]]
ck("feed: a background agent that works for 40 silent minutes is still working", state(E(2460, "prompt"), E(2450, "agent_start", agent="a", aid="1"), E(2400, "stop")) == ("working", [("a", True, False, "")]))
ck("feed: one whose end never came is given up after three hours, as lost and not as finished", state(E(12000, "prompt"), E(11990, "agent_start", agent="a", aid="1"), E(11900, "stop"), E(60, "prompt"), E(50, "stop")) == ("idle", [("a", False, True, "")]),
   state(E(12000, "prompt"), E(11990, "agent_start", agent="a", aid="1"), E(11900, "stop"), E(60, "prompt"), E(50, "stop")))
ck("feed: a turn with no agent that has been silent for half an hour is quiet, as before", state(E(2000, "prompt"))[0] == "quiet")
ck("feed: the label of an agent that never started does not reach the next one", state(E(90, "prompt"), E(80, "agent_task", agent="a", task="refused"), E(70, "stop"), E(60, "prompt"), E(50, "agent_start", agent="a", aid="1"))[1] == [("a", True, False, "")])
FAKE = "gh" + "p_" + "B" * 36                # built here so this file holds nothing that looks like a credential
hook("PreToolUse", sess="s9", **task("a", "x" * 60 + " " + FAKE)); raw = (T / "state/fleet-events/shop.jsonl").read_text()
ck("hook: a credential in a label is hidden before it is written, also when the cut falls inside it", "BBBB" not in raw and "[hidden]" in raw, raw[-300:])

# ---- the view
(shop / ".claude/team.md").write_text("# Team notes\n\n## Everyone\nRun the tests first.\n\n## Screen reviewer\n- Check the phone width.\nmore\n")
ck("every agent's file points to the same heading in team.md that the page reads", all(f'"Everyone" and "{team.label(k)}" are for you' in (R / f"team/agents/{k}.md").read_text() for k in ag), [k for k in ag if f'"{team.label(k)}"' not in (R / f"team/agents/{k}.md").read_text()])
(shop / ".claude/settings.local.json").write_text(json.dumps({"enabledPlugins": {team.PLUGIN: True}}))
hook("PreToolUse", **task("general-purpose", "Look around")); hook("SubagentStart", agent_type="general-purpose", agent_id="g1")
hook("UserPromptSubmit", solo, "s2"); hook("SubagentStart", solo, "s2", agent_type="critic", agent_id="c1")
srcs = team.collect(); v = team.view(srcs, [{"id": "j1", "project": "shop", "group": "needs"}]); P = {p["name"]: p for p in v["projects"]}
a = {x["key"]: x for x in P["shop"]["agents"]}
ck("view: a project shows the shared nine with what each did last here and the project's own note", len(a) == 9 and P["shop"]["enabled"] and a["reviewer"]["last"]["task"].startswith("Review the") and not a["builder"]["last"]
   and a["screen-reviewer"]["note"] == "Check the phone width." and P["shop"]["everyone"] == "Run the tests first.", a)
ck("view: a built-in agent that ran is listed apart from the team, and a job that needs you counts", [o["key"] for o in P["shop"]["other"]] == ["general-purpose"] and P["shop"]["other"][0]["working"] and P["shop"]["needs"] == 1, P["shop"]["other"])
ck("view: a project with its own agents shows only those", P["solo"]["own"] and [x["key"] for x in P["solo"]["agents"]] == ["critic"] and P["solo"]["agents"][0]["working"], P["solo"])
ck("view: a project where the team is not switched on says so", not P["shop-app"]["enabled"])
ck("links: a project whose notes name another is suggested with the line quoted, and a name inside a longer name is not a mention", [(m["from"], m["to"], m["why"]) for m in v["maybe"]] == [("shop-app", "shop", "The phone app of shop")], v["maybe"])
ck("view: a window whose turn has ended is listed as your turn, and an agent keeps one id from start to finish", [w["project"] for w in team.view(team.collect(N + 2), [])["waiting"]] == [] and
   (lambda e: fv.build_sessions(e, N)[0]["runs"][0]["id"] == fv.build_sessions(e + [E(1, "agent_stop", agent="a", aid="q7")], N + 9)[0]["runs"][0]["id"] == "q7")([E(9, "prompt"), E(8, "agent_start", agent="a", aid="q7")]))
hook("UserPromptSubmit", app, "s7"); hook("Stop", app, "s7")
ck("view: that window belongs to its project", [w["project"] for w in team.view(team.collect(), [])["waiting"]] == ["shop-app"])
no = [team.save_link(b, list(P))[0] for b in ({"from": "shop-app", "to": "shop", "on": True}, {"from": "x", "to": "shop", "on": True, "confirm": True}, {"from": "shop", "to": "shop", "on": True, "confirm": True}, {"from": "shop-app", "to": "shop", "on": "yes", "confirm": True})]
yes = team.save_link({"from": "shop-app", "to": "shop", "on": True, "why": "copies its features", "confirm": True}, list(P))[0]
v = team.view(srcs, [])
ck("links: only a confirmed yes between two known projects is saved, and it is not suggested again", no == [400] * 4 and yes == 200 and v["links"] == [{"from": "shop-app", "to": "shop", "why": "copies its features"}] and not v["maybe"], (no, v["links"]))
team.save_link({"from": "shop-app", "to": "shop", "on": False, "confirm": True}, list(P)); v = team.view(srcs, [])
ck("links: a no removes it and it is never asked again", not v["links"] and not v["maybe"])
st = T / "settings.json"; st.write_text(json.dumps({"hooks": {"Stop": [{"hooks": [{"command": "/old/bin/fleet-hook.sh"}]}]}}))
h = team.hook_state(st)
ck("hook state: an older copy counts as installed without labels, and the command replaces it", h["installed"] and not h["labels"] and "/old/bin/fleet-hook.sh" in h["command"], h)

# ---- the page and its addresses
import dashboard as d
class G(d.Handler):
    def __init__(self, path): self.path, self.got = path, None
    _local_host = lambda self: True
    _read_ok = lambda self: self.ok
    ok = True
    def _send(self, code, body, *a, **k): self.got = (code, body, k)
def get(path, ok=True):
    g = G(path); g.ok = ok; g.do_GET(); return g.got
code, html, k = get("/app")
ck("/app is served with a nonce of its own, and holds no project name before the tab is paired", code == 200 and k.get("nonce") and k["nonce"] in html and "__QUARTERDECK_NONCE__" not in html and "shop" not in html)
ck("/api/team needs a paired tab", get("/api/team", False)[0] == 401 and get("/api/team")[0] == 200)
d.demo_set(True)
demo = json.loads(get("/api/team")[1]); names = {p["name"] for p in demo["projects"]}
ck("Demo mode answers from the made-up projects only, and saves no link", names and not names & set(P) and demo["working"], names)
try: code = d.link_api({})[0]
except Exception: code = "refused"
ck("Demo mode refuses to save a link", code != 200); d.demo_set(False)
import shutil
js = re.search(r"<script[^>]*>(.*)</script>", html, re.S).group(1)
if shutil.which("node"):
    EVIL = """x"'><img src=x onerror=1>|y"""
    def evil(o, k=""):                                   # every string in the answer becomes markup, but for the few the page compares with
        return {a: evil(b, a) for a, b in o.items()} if isinstance(o, dict) else [evil(x, k) for x in o] if isinstance(o, list) else (EVIL if isinstance(o, str) and k not in ("group", "actions", "tools") else o)
    v = team.view(srcs, []); v["maybe"] = [{"from": "shop-app", "to": "shop", "why": "w"}]; v["links"] = [{"from": "shop", "to": "shop-app", "why": "w"}]
    job = lambda i, g, a: {"id": i, "project": "shop", "title": "t", "says": "s", "detail": "d", "group": g, "actions": a, "plan": [{"title": "p", "do": ""}], "cost": 1, "limit": 2, "pr": None, "branch": "b"}
    J = {"jobs": [job("a", "needs", ["answer"]), job("b", "progress", [])], "projects": [{"name": "shop", "on": True}], "drafting": [], "draft_errors": {}, "spent": 1, "budget": 2, "request_limit": 9,
         "drafts": [{"id": "1", "project": "shop", "estimate": {"ceiling": 5}, "tickets": [{"title": "t", "body": "One. Two.", "acceptance": ["c"]}]}]}
    stub = """globalThis.CSS = {escape: x => x}; const els = {}, mk = () => ({innerHTML: "", textContent: "", classList: {}, style: {}, focus(){}, matches: () => false}); const seen = [];
globalThis.document = {querySelector: s => els[s] ??= mk(), getElementById: () => null, addEventListener(){}, activeElement: null, hidden: true};
globalThis.location = {hash: "", pathname: "/app"}; globalThis.addEventListener = () => {}; globalThis.scrollY = 0; globalThis.scrollTo = () => {}; globalThis.sessionStorage = {getItem: () => ""};
"""
    tail = f"""
D = {json.dumps(evil(v))}; J = {json.dumps(evil(J))}; const E = D.projects[0].name; const out = [];
for(const h of ["live", "map", "history", "team", "new/" + encodeURIComponent(E), "project/" + encodeURIComponent(E), "project/none"]) for(const labels of [true, false]){{
  D.hook = {{installed: labels, labels, command: E}}; D.projects.forEach(p => {{ p.enabled = labels; }}); location.hash = "#" + h; sel = ""; draw(true); out.push(els["#page"].innerHTML + els["#nav"].innerHTML); }}
for(const r of [...D.working, ...D.finished]) out.push(runDetail(r));
for(const j of J.jobs) out.push(jobDetail(j));
console.log(JSON.stringify({{n: out.length, short: out.filter(x => x.length < 200).length, bad: out.filter(x => /<img/i.test(x)).map(x => x.slice(x.search(/<img/i) - 90, x.search(/<img/i) + 20))}}));"""
    r = subprocess.run(["node", "-"], input=stub + js.replace('"use strict";', "", 1) + tail, capture_output=True, text=True)
    got = json.loads(r.stdout) if r.returncode == 0 else {}
    ck("every page and detail draws, and text from a file, a hook or a model never becomes markup", got.get("n", 0) >= 16 and not got["short"] and not got["bad"], got or r.stderr[-600:])
else: print("  skip  drawing the pages: node is not installed")
print("selftest-team: " + ("FAILED" if bad else "all ok")); sys.exit(bool(bad))
PY
