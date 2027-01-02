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
was = (T / "config/projects.json").read_text(); (T / "plain").mkdir(); (T / "config/projects.json").write_text(json.dumps({**json.loads(was), "moved": {"path": str(T / "not-there")}, "plain": {"path": str(T / "plain")}}))
P = {p["name"]: p for p in team.view(team.collect(), [])["projects"]}; (T / "config/projects.json").write_text(was)
ck("view: a project whose folder has moved, or is no git checkout, is still listed, and a moved one says where it was",
   set(P) == {"shop", "shop-app", "solo", "moved", "plain"} and P["moved"]["gone"] == str(T / "not-there") and not P["moved"]["cd"] and not P["plain"]["gone"] and P["plain"]["cd"], {k: (p["gone"], p["cd"]) for k, p in P.items()})
srcs = team.collect(); v = team.view(srcs, [{"id": "j1", "project": "shop", "group": "needs"}]); P = {p["name"]: p for p in v["projects"]}
a = {x["key"]: x for x in P["shop"]["agents"]}
ck("view: a project shows the shared nine with what each did last here and the project's own note", len(a) == 9 and P["shop"]["enabled"] and a["reviewer"]["last"]["task"].startswith("Review the") and not a["builder"]["last"]
   and a["screen-reviewer"]["note"] == "Check the phone width." and P["shop"]["everyone"] == "Run the tests first.", a)
ck("view: a built-in agent that ran is listed apart from the team, and a job that needs you counts", [o["key"] for o in P["shop"]["other"]] == ["general-purpose"] and P["shop"]["other"][0]["working"] and P["shop"]["needs"] == 1, P["shop"]["other"])
ck("view: a project with its own agents shows only those", P["solo"]["own"] and [x["key"] for x in P["solo"]["agents"]] == ["critic"] and P["solo"]["agents"][0]["working"], P["solo"])
ck("view: a project where the team is not switched on says so", not P["shop-app"]["enabled"])
ck("links: a project whose notes name another is suggested with the line quoted, and a name inside a longer name is not a mention", [(m["from"], m["to"], m["why"]) for m in v["maybe"]] == [("shop-app", "shop", "The phone app of shop")], v["maybe"])
ck("view: a window whose turn has ended is listed as your turn, and an agent keeps one id from start to finish", [w["project"] for w in team.view(team.collect(N + 2), [])["waiting"]] == [] and
   (lambda e: fv.build_sessions(e, N)[0]["runs"][0]["id"] == fv.build_sessions(e + [E(1, "agent_stop", agent="a", aid="q7")], N + 9)[0]["runs"][0]["id"] != "")([E(9, "prompt"), E(8, "agent_start", agent="a", aid="q7")]))
two = fv.build_sessions([E(90, "prompt"), E(80, "agent_start", agent="a", aid="q7"), E(70, "agent_stop", agent="a", aid="q7"), E(60, "agent_start", agent="a", aid="q7"), E(59.5, "agent_start", agent="a"), E(59.4, "agent_start", agent="a")], N)[0]["runs"]
ck("feed: an agent that is resumed is a second run with its own id, and so are two with no id that start in the same second", len({r["id"] for r in two}) == 4 and [r["took"] for r in two][-1] == 10, two)
src = lambda name, sessions, path=None: {"id": name, "name": name, "path": path or "/x/" + name, "about": "", "repo": "", "verify": "", "protected": [], "can_build": False, "own": [], "notes": {}, "enabled": True, "sessions": sessions}
W = lambda *ev: [w["ago"] for w in team.view([src("p", fv.build_sessions(list(ev), N))], [], now=N)["waiting"]]
ck("view: a window whose turn ended 31 minutes ago still waits for you; one that went silent in the middle of a turn does not; after a working day it is dropped",
   W(E(1900, "prompt"), E(1860, "stop")) == [1860] and W(E(1900, "prompt")) == [] and W(E(30000, "prompt"), E(29000, "stop")) == [], (W(E(1900, "prompt"), E(1860, "stop")), W(E(1900, "prompt")), W(E(30000, "prompt"), E(29000, "stop"))))
many = [x for i in range(3) for x in (E(500 - i, "agent_start", agent="a", aid=f"h{i}"), E(400 - i, "agent_stop", agent="a", aid=f"h{i}"))]
hv = lambda **k: team.view([src("p1", fv.build_sessions([E(600, "prompt")] + many, N)), src("p2", fv.build_sessions([E(100, "prompt"), E(90, "agent_start", agent="b", aid="n1")], N), "/x/my folder")], [], now=N, **k)
h = hv(); H = {p["name"]: p for p in h["projects"]}
ck("view: history is newest first across projects, says when it was read, and is left out for a page that does not show it", [r["project"] for r in h["history"]] == ["p2", "p1", "p1", "p1"] and h["at"] == int(N) and hv(days=0)["history"] == [], h["history"])
ck("view: an agent says how many of it run now, a run says how long it took and on which branch, and a project says where it is",
   H["p2"]["other"][0]["last"]["live"] == 1 and H["p1"]["other"][0]["last"]["count"] == 3 and H["p1"]["other"][0]["last"]["live"] == 0 and h["history"][-1]["took"] == 100 and h["history"][0]["branch"] == "b"
   and H["p2"]["cd"] == "cd '/x/my folder'" and H["p1"]["working"] == 1 and H["p2"]["working"] == 1, (H["p1"]["other"], H["p2"]["other"], H["p2"]["cd"]))
over = fv.build_sessions([{**E(90, "prompt"), "worktree": "p"}, {**E(80, "agent_start", agent="a", aid="e1"), "worktree": "p"}, {**E(70, "session_end"), "worktree": "p"}], N)
open_ = fv.build_sessions([{**E(90, "prompt"), "worktree": "p"}, {**E(80, "agent_start", agent="a", aid="e1"), "worktree": "p"}, {**E(70, "agent_stop", agent="a", aid="e1"), "worktree": "p"}, {**E(60, "stop"), "worktree": "p"}], N)
back = lambda sess, path: [r["sid"] for r in team.view([src("p", sess, path)], [], now=N)["finished"]]
ck("view: the way back into a session is given only when its window is over and it began in the project's own folder", (back(over, "/x/p"), back(over, "/x/elsewhere"), back(open_, "/x/p")) == (["z1"], [""], [""]), (back(over, "/x/p"), back(over, "/x/elsewhere"), back(open_, "/x/p")))
lost = fv.build_sessions([E(12000, "prompt"), E(11990, "agent_start", agent="a", aid="1"), E(11900, "stop"), E(60, "prompt"), E(50, "stop")], N)[0]["runs"][0]
ck("feed: a run that was given up says which rule gave it up", lost["lost"] is True and lost["lost_why"] == "3h", lost)
hook("UserPromptSubmit", app, "s7"); hook("Stop", app, "s7")
ck("view: that window belongs to its project", [w["project"] for w in team.view(team.collect(), [])["waiting"]] == ["shop-app"])
no = [team.save_link(b, list(P))[0] for b in ({"from": "shop-app", "to": "shop", "on": True}, {"from": "x", "to": "shop", "on": True, "confirm": True}, {"from": "shop", "to": "shop", "on": True, "confirm": True}, {"from": "shop-app", "to": "shop", "on": "yes", "confirm": True})]
yes = team.save_link({"from": "shop-app", "to": "shop", "on": True, "why": "copies its features", "confirm": True}, list(P))[0]
v = team.view(srcs, [])
ck("links: only a confirmed yes between two known projects is saved, and it is not suggested again", no == [400] * 4 and yes == 200 and v["links"] == [{"from": "shop-app", "to": "shop", "why": "copies its features"}] and not v["maybe"], (no, v["links"]))
team.save_link({"from": "shop-app", "to": "shop", "on": False, "confirm": True}, list(P)); v = team.view(srcs, [])
ck("links: a no removes it and it is never asked again", not v["links"] and not v["maybe"])
st, was = T / "settings.json", T / "old" / "fleet-hook.sh"; was.parent.mkdir(); was.touch(); st.write_text(json.dumps({"hooks": {"Stop": [{"hooks": [{"command": str(was)}]}]}}))
h = team.hook_state(st); was.unlink(); gone = team.hook_state(st)
ck("hook state: a copy whose file is gone (an update removed its folder) counts as not installed, and the command replaces it", not gone["installed"] and str(was) in gone["command"], gone)
import livework
ck("the recorder is saved by a path that outlives a Homebrew update", livework.lasting("/opt/homebrew/Cellar/qtdeck/0.3.0/libexec/bin/fleet-hook.sh") == "/opt/homebrew/opt/qtdeck/libexec/bin/fleet-hook.sh" and livework.lasting(R / "bin") == str(R / "bin"))
ck("the command that adds the team needs no folder: a Homebrew copy has no .claude-plugin", team.view([], [])["plugin"]["add"].endswith(" ajmujaa/quarterdeck"))
ck("hook state: an older copy counts as installed without labels, and the command replaces it", h["installed"] and not h["labels"] and str(was) in h["command"], h)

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
_css = re.sub(r"@font-face\{[^}]*\}", "", html[html.index("<style>"):html.index("</style>")])
_fams = set(re.findall(r'@font-face\{font-family:"([^"]+)"', html)); _files = re.findall(r'(?:url\("|rel="preload" href=")(/assets/vendor/fonts/[^"]+)"', html)
_named = [m.strip() for m in re.findall(r"(?<![-\w])font(?:-family)?\s*:\s*([^;}]+)", _css) if not re.search(r"var\(--(?:font|mono)\)$|^inherit$", m.strip())]
_sizes = [float(x) for x in re.findall(r"(?<![-\w])font(?:-size)?\s*:[^;}]*?(\d+(?:\.\d+)?)px", _css)]
ck("the new screens are set in one font, Geist, from one file that ships with the page and is asked for before it is drawn: the computer's monospace is for what is typed or pasted, no other family is named, and no text is under 12px",
   _fams == {"Geist"} and _files == ["/assets/vendor/fonts/geist-variable.woff2"] * 2 and (R / "dashboard" / _files[0][1:]).is_file() and '--font:"Geist",system-ui,' in html and not _named and _sizes and min(_sizes) >= 12, (_fams, _named[:3], _files[:2], sorted(set(_sizes))))
ck("a review with no diff to show keeps no room for one in the stylesheet: every rule that makes that room leaves it out", not re.search(r"main\.wide(?!:not\(\.lone\))(\{--blk|>\.body\{(max-width:calc\(1160|display:grid))", html) and html.count("main.wide:not(.lone)") >= 6, html.count("main.wide:not(.lone)"))
ck("/api/team needs a paired tab", get("/api/team", False)[0] == 401 and get("/api/team")[0] == 200)
d.demo_set(True)
demo = json.loads(get("/api/team")[1]); names = {p["name"] for p in demo["projects"]}
ck("Demo mode answers from the made-up projects only, and saves no link", names and not names & set(P) and demo["working"], names)
try: code = d.link_api({})[0]
except Exception: code = "refused"
ck("Demo mode refuses to save a link", code != 200); d.demo_set(False)
import shutil
js = re.findall(r"<script nonce[^>]*>(.*?)</script>", html, re.S)[-1]            # the last one is the page; the first only sets light or dark
if shutil.which("node"):
    EVIL = """x"'><img src=x onerror=1>|y"""
    def evil(o, k=""):                                   # every string in the answer becomes markup, but for the few the page compares with
        return {a: evil(b, a) for a, b in o.items()} if isinstance(o, dict) else [evil(x, k) for x in o] if isinstance(o, list) else (EVIL if isinstance(o, str) and k not in ("group", "actions", "tools") else o)
    v = team.view(srcs, []); v["maybe"] = [{"from": "shop-app", "to": "shop", "why": "w"}]; v["links"] = [{"from": "shop", "to": "shop-app", "why": "w"}]
    job = lambda i, g, a: {"id": i, "project": "shop", "title": "t", "says": "s", "detail": "d", "group": g, "actions": a, "plan": [{"title": "p", "do": "d"}], "cost": 1, "limit": 2, "pr": None, "branch": "b", "status": "x", "short": "s", "started": "t", "steps": [{"title": "s", "state": "done", "says": "v", "cost": 1}]}
    J = {"jobs": [job("a", "needs", ["answer"]), job("b", "progress", [])], "projects": [{"name": "shop", "on": True}], "drafting": [], "draft_errors": {}, "spent": 1, "budget": 2, "request_limit": 9,
         "drafts": [{"id": "1", "project": "shop", "estimate": {"ceiling": 5}, "tickets": [{"title": "t", "body": "One. Two.", "acceptance": ["c"]}]}]}
    stub = """globalThis.CSS = {escape: x => x}; const els = {}, mk = () => ({innerHTML: "", textContent: "", classList: {}, style: {}, focus(){}, matches: () => false}); const seen = [];
globalThis.document = {querySelector: s => s === "dialog[open]" ? null : els[s] ??= mk(), getElementById: () => null, addEventListener(){}, activeElement: null, hidden: true};
globalThis.location = {hash: "", pathname: "/app"}; globalThis.on = {}; globalThis.addEventListener = (k, f) => { on[k] = f; }; globalThis.scrollY = 0; globalThis.scrollTo = () => {}; globalThis.sessionStorage = {getItem: () => ""};
globalThis.history = {state: null, replaceState(s){ this.state = s; }, pushState(){}}; globalThis.getSelection = () => ({isCollapsed: true}); const kept = {}; globalThis.localStorage = {getItem: () => null, setItem(k, v){ kept[k] = v; }, removeItem(){}}; globalThis.fetch = async p => ({status: 200, ok: true, json: async () => ANSWER(p)});
"""
    tail = f"""
const gateAsked = kept["quarterdeck.return"], gateShown = els["#gate"] && els["#gate"].hidden === false; els["#gate"].hidden = true;      // this tab has no link: the page showed "run qtdeck dashboard". The pages are drawn all the same, to be read
D = {json.dumps(evil(v))}; J = {json.dumps(evil(J))}; const E = D.projects[0].name, out = [], said = [], is = (what, ok, got) => {{ if(!ok) said.push(what + ": " + JSON.stringify(got)); }};
for(const r of D.history){{ r.started_ago = 900; if(!r.running) r.ended_ago = 60; }}
// what a page asks for itself, with hostile text in every field (the job, the jobs that ended, the settings, the ready checklist)
let KIND = "prove", ENDED = null;
const JOB = {{...J.jobs[0], pr: E, files: [{{path: E, add: 1, del: 2, patch: "+" + E + "\\n-" + E + "\\n " + E, cut: true}}], more_files: 2, head: "abc", moved: true, checks: [{{command: E, before: E, after: E, ok: false, refused: true}}], acceptance: [E],
  findings: [{{severity: E, file: E, line: E, title: E, body: E}}], pr_info: {{number: 1, open: true, draft: false, conflict: true, base: E, passed: 1, failed: 0, pending: 0}}, can_open_pr: true, no_repo: true, merge: E, why: E}};
const ANSWER = p => p.startsWith("/api/job") ? JOB : p.startsWith("/api/history") ? {{jobs: ENDED || [{{...J.jobs[0], outcome: E, finished: new Date(D.at * 1000).toISOString()}}]}}
  : p.startsWith("/api/settings") ? {{data_folder: E, program_folder: E, commit: E, model: E, projects: 1, limits: {{spent_today: 1, limits: {{day: {{value: E, default: E}}, cycle: {{value: null, default: "5"}}, call: {{value: null, default: null}}}}}}, schedules: [{{id: E, project: E, duty: E, args: [E], every: E, at: E, paused: true}}, {{id: E, project: E, duty: E, every: "6h", seconds_until: 60}}]}}
  : p.startsWith("/api/firstrun") ? {{items: [{{key: "git", label: E, state: "have", detail: E}}, {{key: E, label: E, state: "lack", detail: E}}, {{key: "claude", label: E, state: "lack", detail: E, fix: {{command: E, note: E}}}}]}}
  : p.startsWith("/api/ready") ? {{items: [{{key: "verify", state: "todo", detail: E}}], next: {{kind: KIND, text: E, command: E}}, running: {{prove: false}}, last_error: {{prove: E}}}} : {{}};
const tick = () => new Promise(r => setTimeout(r)), show = async h => {{ for(const k in X) delete X[k]; location.hash = "#" + h; sel = ""; draw(true); await tick(); draw(true); return els["#page"].innerHTML + els["#nav"].innerHTML; }};
(async () => {{
  D.projects.forEach(p => {{ p.gone = ""; }});
  for(const h of ["live", "projects", "brain", "history", "history/1/" + encodeURIComponent(E), "team", "settings", "setup", "job/a", "new/" + encodeURIComponent(E), "project/" + encodeURIComponent(E), "project/none", "%E0%A4%A"]) for(const labels of [true, false]){{
    D.hook = {{installed: labels, labels, command: E}}; D.projects.forEach(p => {{ p.enabled = labels; }}); J.projects.forEach(p => {{ p.on = labels; }}); KIND = labels ? "prove" : "set-verify";
    form.prop = labels ? null : {{proposal: {{name: E, entry: {{verify: E}}}}, profile: {{stack: {{summary: E}}}}, registered: {{name: E}}}}; form.undo = {{id: "a", cmd: E}}; out.push(await show(h)); }}
  const lostP = D.projects[0], keep1 = [lostP.enabled, lostP.needs, lostP.working], keepJ = J.projects; J.projects = [{{name: lostP.name, on: true}}]; Object.assign(lostP, {{gone: E, enabled: false, needs: 0, working: 0}}); const gone1 = projectPage(lostP.name)[1], gone2 = projects()[1], gone3 = newWork(lostP.name)[1]; [lostP.enabled, lostP.needs, lostP.working] = keep1; lostP.gone = ""; J.projects = keepJ; out.push(gone1, gone2, gone3);
  D.first_run = true; const first1 = await show("live"), firstAt = ["Claude Code", cap(E), "Git"].map(k => first1.indexOf("<b>" + esc(k) + "</b>")); D.first_run = false; out.push(first1);
  B.state = {{memory: {{projects: [{{slug: E, label: E, count: 1, project: E, items: [{{name: E}}]}}]}}, connectors: [{{name: E, label: E, connected: true, items: []}}]}};
  const G = brainGraph(); for(const n of G.nodes) out.push(brainNode(n, G) + brainList({{kind: "hub", key: n.id}}, G).padEnd(200));
  for(const g of [...groups(D.working, "w"), ...groups(D.finished, "f")]) out.push(runDetail(g));
  for(const j of J.jobs) out.push(jobDetail(j));
  out.push(turnDetail({{id: E, project: E, ago: 5, branch: E, sid: E}}).padEnd(200));
  // what the page decides, with plain values
  const run = (o = {{}}) => ({{id: "s-" + Math.random(), key: "k", who: "Builder", task: "", project: "p", started_ago: 120, ended_ago: null, running: true, lost: false, ...o}});
  const gs = groups([run(), run(), run({{task: "other"}}), run({{project: "q"}})], "w");
  is("the same agent on the same task in the same project is one row", gs.length === 3 && gs[0].runs.length === 2 && new Set(gs.map(g => g.id)).size === 3, gs.map(g => [g.id, g.runs.length]));
  const jb = (status, actions, o = {{}}) => ({{id: "x", project: "p", title: "t", says: "s", detail: "d", group: "needs", status, actions, plan: [], steps: [{{title: "Builder", state: "done", says: "BRANCH", cost: 1}}, {{title: "Caulker (cycle 2)", state: "done", says: "FIXED", cost: 0}}], cost: 15.2, limit: 15, branch: "b", pr: null, started: null, ...o}});
  const mains = h => (h.match(/class="btn main"/g) || []).length, cap1 = jobDetail(jb("stopped-ceiling", ["continue", "hide"])), rev = jobDetail(jb("awaiting-review", ["diff", "remove"])), ask = jobDetail(jb("needs-human", ["answer"], {{plan: [{{title: "a", do: "b"}}]}})), fail = jobDetail(jb("failed", ["hide"], {{branch: null}}));
  is("a job at its limit asks for the new limit, and continuing is its one main button", mains(cap1) === 1 && /id="l-x"[^>]*value="20"/.test(cap1) && /Raise the limit and continue/.test(cap1), cap1.slice(0, 900));
  is("a job that is ready has one main button, and it opens the review", mains(rev) === 1 && /class="btn main" href="#job\\/x"/.test(rev), rev.slice(0, 900));
  is("a question has one main button, the answer", mains(ask) === 1 && /data-do="answer\\|x"/.test(ask), ask.slice(0, 900));
  is("a failed job with nothing else to do has one main button, putting it away", mains(fail) === 1 && /class="btn main" data-do="hide\\|x"/.test(fail), fail.slice(0, 900));
  is("a step says how it ended in plain words, and a step with a ship's name says what it does", /<span class="t">Branch, \\$1\\.00<\\/span>/.test(rev) && /<b>Caulker \\(cycle 2\\)<\\/b><small>Fixes what the review found<\\/small>/.test(rev) && /<b>Builder<\\/b><small><\\/small>/.test(rev), rev.slice(-700));
  is("what is typed is one shell word, whatever it holds", sh("it's a $(test)") === "'it'\\\\''s a $(test)'", sh("it's a $(test)"));
  D.projects[0].own = false; D.projects[0].enabled = false; D.projects[0].cd = "cd /x"; D.links = [];
  is("with no team set up, the command opens plain Claude Code in the folder", ncmd(E, "do it") === "cd /x && claude 'do it'" && command(E, "do it") === "/team:run do it", ncmd(E, "do it"));
  is("only a pull request on GitHub becomes a link", gh("https://github.com/a/b/pull/12") && !gh("javascript:alert(1)") && !gh("https://github.com.evil.io/a/b/pull/1") && !gh("https://github.com/a/b/pull/1?x=<script>"), "");
  location.hash = "#%E0%A4%A"; is("an address that is not valid text still opens a page", route()[0] === "%E0%A4%A", route());
  location.hash = "#history"; D.history = [run({{running: false, ended_ago: 60}}), run({{running: false, ended_ago: 60, lost: true, task: "gone"}})].map(r => ({{...r, project: E}})); const hp = await show("history");
  is("a run that stopped reporting is not counted as finished", /: 1 run finished, 1 stopped reporting/.test(hp), hp.slice(hp.indexOf("title"), hp.indexOf("title") + 300));
  const now = new Date(D.at * 1000).toISOString(); ENDED = [{{...jb("failed", []), id: "h1", project: E, outcome: "Put away", cost: 3.1, finished: now}}, {{...jb("awaiting-review", []), id: "h2", project: E, outcome: "Merged", cost: 1, finished: now}}]; const hq = await show("history"); ENDED = null;
  is("a job that failed and was put away says so in red, and one that was merged stays quiet", /class="row bad" href="#job\\/h1"[\\s\\S]*?<span class="t">Failed, put away<span class="soft">, \\$3\\.10<\\/span>/.test(hq) && /class="row " href="#job\\/h2"[\\s\\S]*?<span class="t">Merged<span/.test(hq), hq.slice(hq.indexOf("Jobs that ended"), hq.indexOf("Jobs that ended") + 900));
  const dr = id => ({{id, project: E, estimate: {{ceiling: 5}}, tickets: [{{title: "t", body: "b", acceptance: ["c"]}}]}});
  J.drafts = [dr("1"), dr("2")]; J.projects = [{{name: E, on: true}}]; const nw1 = newWork(E)[1]; J.projects = [{{name: E, on: false}}]; const nw2 = newWork(E)[1]; J.drafts = [];
  is("New work shows one filled button, whatever is on it: the first draft's, or the one that makes a draft", mains(nw1) === 1 && mains(nw2) === 1 && /class="btn main" data-do="start\\|/.test(nw1) && /class="btn main" data-do="start\\|/.test(nw2), [mains(nw1), mains(nw2)]);
  const P0 = D.projects[0], wr = run({{key: "team:tester", who: "Tester", task: "T1", project: P0.name}}), cl = run({{key: "", who: "Claude", project: P0.name}});
  P0.agents = [{{key: "tester", id: "team:tester", name: "Tester", what: "w", note: "", last: {{...wr, count: 1, live: 1}}, working: true}}]; P0.other = []; D.working = [wr, cl]; const pp = projectPage(P0.name)[1], at = pp.indexOf("<h2>Working now</h2>"), wn = pp.slice(at, pp.indexOf("</section>", at)); D.working = [];
  is("a working agent is on its project's page once, as the team row that opens its run, and Claude itself keeps its row under Working now", (pp.match(/class="who" title="Tester"/g) || []).length === 1 && /<li><a class="row on" href="#live\\/[^"]+"><span class="dot"><\\/span><span class="who" title="Tester">/.test(pp) && /title="Claude"/.test(wn) && !/title="Tester"/.test(wn), wn.slice(0, 900));
  const w2 = run({{key: "team:tester", who: "Tester", task: "T2", project: P0.name}}); P0.agents[0].last = {{...w2, count: 2, live: 2}}; D.working = [wr, w2, cl]; const p2 = projectPage(P0.name)[1], a2 = p2.indexOf("<h2>Working now</h2>"), wn2 = p2.slice(a2, p2.indexOf("</section>", a2)), hrefs = [...p2.matchAll(/<li><a class="row on" href="(#live\\/[^"]+)"><span class="dot"><\\/span><span class="who" title="Tester">/g)].map(m => m[1]); D.working = [];
  is("an agent on two tasks has a row for each in its team, each opening its own run, and none under Working now", hrefs.length === 2 && hrefs[0] !== hrefs[1] && /class="what">T1</.test(p2) && /class="what">T2</.test(p2) && !/title="Tester"/.test(wn2) && !/2 working/.test(p2), [hrefs, wn2.slice(0, 300)]);
  const BG = {{nodes: [{{id: "p", label: "P", kind: "Project", state: "attn", sub: "", lines: []}}, ...Array.from({{length: 14}}, (_, i) => ({{id: "k" + i, label: "K" + i, parent: "p", kind: "Job", state: i === 13 ? "attn" : i === 12 ? "live" : "idle", sub: "S" + i, lines: []}}))]}}, bn = brainNode(BG.nodes[0], BG), bl = brainList({{kind: "state", key: "live"}}, BG), bh = brainList({{kind: "hub", key: "p", only: "attn"}}, BG);
  is("on the Brain the state of a dot is in its colour, everything connected to it is listed with what needs you first, and a list says what each row is doing in place of its own title", /<p class="st-need">Needs you<\\/p>/.test(bn) && (bn.match(/class="lk"/g) || []).length === 14 && bn.indexOf(">K13<small") > 0 && bn.indexOf(">K13<small") < bn.indexOf(">K12<small") && bn.indexOf(">K12<small") < bn.indexOf(">K0<") && /<h2 title="Working: 1">/.test(bl) && !/st-on/.test(bl) && /K12<small class="soft">S12<\\/small>/.test(bl) && /<h2 title="P, needs you: 1">/.test(bh) && !/st-need/.test(bh), [bn.slice(0, 700), bl, bh]);
  const m1 = mark("It is on the local branch fix/a-b. Nothing was pushed.", "fix/a-b");
  is("a branch or a command we know is set as typed inside a sentence, and only as a whole word", m1 === 'It is on the local branch <code>fix/<wbr><span class="nb">a-b</span></code>. Nothing was pushed.' && mark("prefix/a-bc", "fix/a-b") === "prefix/a-bc" && mark("prefix/a-b.", "fix/a-b") === "prefix/a-b." && mark("npm test is set.", "npm test") === "<code>npm test</code> is set." && mark("x", "") === "x" && !/<img/.test(mark(E, E)), [m1, mark("npm test is set.", "npm test")]);
  const hy = brk("git -C /a/my-app merge --no-ff month-limit"), txt = h => h.replace(/<[^>]+>/g, "");
  is("a name with a hyphen stays in one piece, and what is copied is the command and nothing else", hy === 'git <span class="nb">-C</span> /a/<wbr><span class="nb">my-app</span> merge <span class="nb">--no-ff</span> <span class="nb">month-limit</span>' && txt(hy) === "git -C /a/my-app merge --no-ff month-limit" && txt(brk(E + "-x/" + E)) === esc(E + "-x/" + E), [hy, brk(E + "-x/" + E)]);
  is("a long path may break after a slash, never before its first one, and a command quoted in a note is set as typed", brk("cd /a/b") === "cd /a/<wbr>b" && code("src/x.py") === "<code>src/<wbr>x.py</code>" && quoted("Run `npm test` first") === "Run <code>npm test</code> first" && !/<img/.test(quoted("`" + E + "`")), [brk("cd /a/b"), quoted("Run `npm test` first")]);
  globalThis.innerWidth = 390; const nar = await show("live"); delete globalThis.innerWidth; const wid = await show("live");
  is("on a narrow window, where a row opens a page of its own, no row is marked as the chosen one", !/aria-pressed="true"/.test(nar) && /aria-pressed="true"/.test(wid), nar.slice(0, 300));
  J.jobs = [jb("needs-human", ["hide"], {{id: "n1", project: P0.name, says: "Needs you", short: "nothing was built: the builder said no."}}), jb("needs-human", ["hide"], {{id: "n2", project: P0.name, says: "Needs you", short: ""}})]; sel = ""; const lw = live()[1], nu = lw.slice(lw.indexOf("<h2>Needs you</h2>"), lw.indexOf("<h2>Working</h2>")), pw = projectPage(P0.name)[1], back1 = jobPage("n1")[1], back2 = jobPage("gone")[1]; location.hash = "#job/n1"; const nav1 = nav(); location.hash = "#job/gone"; const nav2 = nav(); J.jobs = [];
  is("a job that only says it needs you says why under its title, in the first words of what happened, and says nothing twice", /<span class="w">Nothing was built<\\/span>/.test(nu) && (nu.match(/class="w"/g) || []).length === 1 && /<small class="st-need">Nothing was built<\\/small>/.test(pw) && !/>Needs you<\\/small>/.test(pw), nu.slice(0, 700));
  is("the way back from a review is Live while the job is on it, and History once it is decided", /href="#live\\/j%3An1">Back to Live</.test(back1) && /href="#history">Back to History</.test(back2), [back1.slice(0, 260), back2.slice(0, 260)]);
  is("on a review the menu marks the page its way back goes to", /href="#live" title="Live" aria-current="page"/.test(nav1) && /href="#history" title="History" aria-current="page"/.test(nav2) && !/title="Live" aria-current/.test(nav2), [nav1.slice(0, 300), nav2.slice(0, 300)]);
  const d0 = D.days; D.days = 0; X["/api/history"] = {{v: 1}}; X["/api/settings"] = {{v: 1}}; location.hash = "#job/gone"; on.hashchange({{oldURL: "http://x/app#history/1/toy"}}); const from = jobPage("gone")[1], keptX = ("/api/history" in X) && !("/api/settings" in X); history.state = null; on.hashchange({{oldURL: "http://x/app#live"}}); const from2 = jobPage("gone")[1]; D.days = d0; for(const k in X) delete X[k];
  is("a decided job opened from a day of History goes back to that day and project, and to today from anywhere else; the jobs that ended stay known from page to page", /href="#history\\/1\\/toy">Back to History</.test(from) && /href="#history">Back to History</.test(from2) && keptX, [from.slice(0, 260), from2.slice(0, 260), keptX]);
  D.history = []; const hf = await show("history/0/" + encodeURIComponent(P0.name));
  is("History for one project says so when it is empty, and says the spend is every project's", hf.includes("No agent has worked in " + esc(P0.name) + " yet today.") && /spent today in every project by jobs/.test(hf), hf.slice(0, 700));
  is("a flag, a bare double hyphen and a quoted placeholder stay in one piece, also in a project's note", brk('--verify "<command>"') === '<span class="nb">--verify</span> <span class="nb">&#34;&#60;command&#62;&#34;</span>' && quoted("run `npm test -- --run`") === 'run <code>npm test <span class="nb">--</span> <span class="nb">--run</span></code>', [brk('--verify "<command>"'), quoted("run `npm test -- --run`")]);
  location.hash = "#history"; gate(); const g1 = kept["quarterdeck.return"]; location.hash = "#pair=abcdefghijklmnopqrst"; gate(); const g2 = kept["quarterdeck.return"]; els["#gate"].hidden = true; location.hash = "#history";
  is("the note for the next sign-in holds the page that was asked for, and never a sign-in link", /^\\d+#history$/.test(g1) && /^\\d+$/.test(g2), [g1, g2]);
  is("a project whose folder is gone says so first, is offered no work and no build, and is in the open on Projects", gone1.includes("Its folder is not there") && !gone1.includes("New work</a>") && !gone1.includes("build here") && gone2.includes("<h2>Folder not there</h2>") && gone3.split("<option ").length === D.projects.length, [gone1.includes("New work</a>"), gone1.includes("Let Quarterdeck build here"), gone2.includes("<h2>Folder not there</h2>"), gone3.split("<option ").length, D.projects.length]);
  is("a new data folder opens on Set up instead of Live: what is needed and missing first, what is optional next, what is ready last", first1.includes("Set up Quarterdeck") && firstAt[0] > 0 && firstAt[0] < firstAt[1] && firstAt[1] < firstAt[2], firstAt);
  is("a tab with no link shows the sign-in page, and notes the time so the next sign-in comes back here", gateShown && +gateAsked > 0, [gateShown, gateAsked]);
  const f0 = globalThis.fetch; let sig = null; globalThis.fetch = (p, o) => {{ sig = o && o.signal; return Promise.reject(new Error("timed out")); }}; await load(); const stale = nav(), free = loading === null, said1 = failed; globalThis.fetch = f0; failed = "";
  is("a read that never answers is given up after a while: the page says it is not updating in its own words, and the next read can start", sig instanceof AbortSignal && /Not updating since/.test(stale) && free && said1 === "Quarterdeck did not answer.", [String(sig), stale.slice(0, 200), free, said1]);
  els["#gate"].hidden = false; els["#page"].innerHTML = "KEPT"; draw(true); is("nothing is drawn over the sign-in page", els["#page"].innerHTML === "KEPT", els["#page"].innerHTML.slice(0, 80)); els["#gate"].hidden = true;
  const ck0 = JOB.checks; JOB.checks = [{{command: "a", before: "passed", after: "failed"}}, {{command: "b", before: "passed", after: "passed"}}, {{command: "c", before: "passed", after: "failed", refused: true}}]; const jr = await show("job/a"); JOB.checks = ck0; const jq = await show("job/a");
  is("a review says at the top how many of the project's checks did not pass, and nothing when none failed because of the code", /<p class="gap st-bad">1 of 3 checks did not pass\\. See the project's checks below\\.<\\/p>/.test(jr) && !/did not pass/.test(jq), jr.slice(jr.indexOf("st-bad") - 80, jr.indexOf("st-bad") + 160));
  const fl0 = JOB.files, mf0 = JOB.more_files; JOB.files = []; JOB.more_files = 0; const r0 = await show("job/a"); JOB.files = fl0; JOB.more_files = mf0; const r1 = await show("job/a"); for(const k in X) delete X[k]; const r2 = jobPage("a")[1]; X[jobAt("a")] = {{p: Promise.resolve(), e: "Quarterdeck did not answer."}}; const r3 = jobPage("a")[1]; delete X[jobAt("a")];
  is("a review with no diff to show (no files, or it could not be read) is one column like any other page; with files, and while it reads, it keeps the room for the diff", /<main class="wide lone">/.test(r0) && /<main class="wide">/.test(r1) && /<main class="wide">.*Reading the change/s.test(r2) && /<main class="wide lone">.*could not be shown/s.test(r3), [r0.slice(0, 40), r1.slice(0, 40), r2.slice(0, 40), r3.slice(0, 40)]);
  D.history = [run({{running: false, started_ago: 90000, ended_ago: 60, project: P0.name}})]; const hz = await show("history"), hn = await show("history/3/" + encodeURIComponent(P0.name));
  is("a run that began before the day shown says which day it began, and the date in a title stays in one piece", /Started [^\\d<]+ \\d/.test(hz) && /<h2 class="title">[^<]*, <span class="nb">[^<]+:<\\/span> \\d+ runs? finished/.test(hn), [hz.slice(hz.indexOf("Started"), hz.indexOf("Started") + 60), hn.slice(hn.indexOf("title"), hn.indexOf("title") + 200)]);
  const dz = D.days; D.days = 0; location.hash = "#history/3"; failed = "Quarterdeck did not answer."; const hw = history_()[1]; failed = ""; const hr = history_()[1]; D.days = dz;
  is("a day of History that could not be read says so with a way to try again, in place of reading for ever", hw.includes("Quarterdeck did not answer.") && /data-do="reload"/.test(hw) && !/Reading that day/.test(hw) && /Reading that day/.test(hr), [hw.slice(-300), hr.slice(-120)]);
  const f1 = globalThis.fetch; globalThis.fetch = async p => ({{status: 200, ok: true, json: async () => p.startsWith("/api/team") ? {{...D}} : p.startsWith("/api/jobs") ? J : ANSWER(p)}}); D.days = 1; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}}; location.hash = "#history/3"; on.hashchange({{oldURL: "http://x/app#history"}}); const early = els["#page"].innerHTML; await tick(); await tick(); const late = els["#page"].innerHTML; document.activeElement = null; globalThis.fetch = f1; D.days = dz; location.hash = "#history";
  is("a day picked in History is drawn once it is read, also while the picker still has the keyboard", /Reading that day/.test(early) && !/Reading that day/.test(late) && /class="title"/.test(late), [early.slice(-200), late.slice(0, 300)]);
  D.days = 0; location.hash = "#history/3"; failed = "Quarterdeck did not answer."; draw(true); const sad = els["#page"].innerHTML; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}}; globalThis.fetch = async p => ({{status: 200, ok: true, json: async () => p.startsWith("/api/team") ? {{...D}} : p.startsWith("/api/jobs") ? J : ANSWER(p)}}); await reload(); const glad = els["#page"].innerHTML; document.activeElement = null; globalThis.fetch = f1; D.days = dz; location.hash = "#history";
  is("a day of History that could not be read is drawn once Quarterdeck answers again, also while the day picker has the keyboard", /did not answer/.test(sad) && !/did not answer/.test(glad) && /class="title"/.test(glad), [sad.slice(-160), glad.slice(0, 260)]);
  D.days = 1; await show("history"); const calm = els["#page"].innerHTML, h7 = D.history; failed = "Quarterdeck did not answer."; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}}; globalThis.fetch = async p => ({{status: 200, ok: true, json: async () => p.startsWith("/api/team") ? {{...D, history: []}} : p.startsWith("/api/jobs") ? J : ANSWER(p)}}); await reload(); const still = els["#page"].innerHTML; document.activeElement = null; draw(); const left7 = els["#page"].innerHTML; globalThis.fetch = f1; D.history = h7; D.days = dz; location.hash = "#history";
  is("an outage that took nothing off the page redraws nothing under the hands on the day picker; the page is drawn again when they leave it", still === calm && left7 !== calm, [calm.length, still.length, left7.length]);
  {{ const go = []; globalThis.fetch = p => p.startsWith("/api/history") ? new Promise(r => go.push(() => r({{status: 200, ok: true, json: async () => ANSWER(p)}}))) : f1(p); for(const k in X) delete X[k]; location.hash = "#history"; draw(true); const rd = els["#page"].innerHTML; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}}; go.pop()(); await tick(); await tick(); const got = els["#page"].innerHTML;
    X["/api/history"].at = 0; ENDED = []; draw(true); go.pop()(); await tick(); await tick(); const later = els["#page"].innerHTML; document.activeElement = null; draw(); const left = els["#page"].innerHTML; ENDED = null; globalThis.fetch = f1; for(const k in X) delete X[k];
    is("the first answer History reads for itself is drawn when it arrives, also while the day picker has the keyboard, and until then today's page says in its place that it is reading; a later answer waits until the hands leave the picker", /<h2>Jobs that ended<\\/h2><p class="soft">Reading them…<\\/p>/.test(rd) && /<h2>Jobs that ended<\\/h2><ul>/.test(got) && later === got && !/Jobs that ended/.test(left), [rd.slice(-160), got.slice(-260), later === got, left.slice(-160)]); }}
  {{ let asked = 0; const x2 = X["/api/history"] = {{p: Promise.resolve(), at: Date.now(), e: "Quarterdeck did not answer.", v: {{jobs: []}}}}; location.hash = "#history"; failed = "Quarterdeck did not answer."; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}};
    globalThis.fetch = p => p.startsWith("/api/history") ? (asked++, new Promise(() => {{}})) : Promise.resolve({{status: 200, ok: true, json: async () => p.startsWith("/api/team") ? {{...D}} : p.startsWith("/api/jobs") ? J : ANSWER(p)}}); await reload(); document.activeElement = null; globalThis.fetch = f1;
    is("once Quarterdeck answers again the jobs that ended are asked for again, also while the day picker has the keyboard, and the answer the page kept stays", asked === 1 && X["/api/history"] === x2 && !!x2.v, [asked, X["/api/history"] === x2, !!x2.v]); delete X["/api/history"]; D.days = dz; }}
  globalThis.fetch = () => new Promise(() => {{}}); location.hash = "#history/3/" + encodeURIComponent(P0.name); const hdots = history_()[1]; globalThis.fetch = f1; for(const k in X) delete X[k]; location.hash = "#history";
  is("while the jobs that ended are read, an earlier day says so once, in the line of what they cost, and no full stop follows its three dots", /cost… <a /.test(hdots) && !/Jobs that ended/.test(hdots), hdots.slice(0, 500));
  {{ let asked = 0, fine = false; const x4 = X["/api/history"] = {{p: Promise.resolve(), at: Date.now(), e: "Quarterdeck did not answer."}}, h8 = D.history; location.hash = "#history"; draw(true); const sadly = els["#page"].innerHTML; document.activeElement = {{id: "h-day", matches: () => true, closest: () => null, focus(){{}}}}; x4.at = Date.now() - 61000;
    globalThis.fetch = p => p.startsWith("/api/history") ? (asked++, fine ? f1(p) : Promise.reject(new Error("x"))) : Promise.resolve({{status: 200, ok: true, json: async () => p.startsWith("/api/team") ? {{...D, history: []}} : p.startsWith("/api/jobs") ? J : ANSWER(p)}});
    await reload(); await tick(); await tick(); const again1 = asked, same = els["#page"].innerHTML === sadly; x4.at = Date.now() - 61000; fine = true; await reload(); await tick(); await tick(); const healed = els["#page"].innerHTML; document.activeElement = null; globalThis.fetch = f1; D.history = h8; D.days = dz; delete X["/api/history"];
    is("when only the read of the jobs that ended failed it is asked again after a minute, also while the day picker has the keyboard: a try that fails the same way redraws nothing under the hands, and the answer is drawn when it comes", /did not answer/.test(sadly) && again1 === 1 && same && asked === 2 && !/did not answer/.test(healed), [again1, same, asked, healed.slice(-200)]); }}
  {{ const x5 = X["/api/history"] = {{p: Promise.resolve(), at: Date.now(), e: "Quarterdeck did not answer.", v: {{jobs: []}}}}; X["/x"] = {{p: Promise.resolve(), e: "Quarterdeck did not answer."}}; globalThis.fetch = () => Promise.reject(new Error("x")); location.hash = "#history"; failed = "Quarterdeck did not answer."; await acts.reload(); failed = ""; globalThis.fetch = f1;
    is("Try again in the menu asks again for what could not be read, and keeps an answer a page already has", X["/api/history"] === x5 && !!x5.v && !("/x" in X), [X["/api/history"] === x5, !!x5.v, "/x" in X]); delete X["/api/history"]; }}
  history.state = {{at: "#history/2"}}; location.hash = "#job/gone"; D.days = 0; on.hashchange({{oldURL: "http://x/app#live"}}); const from3 = jobPage("gone")[1]; D.days = dz; history.state = null; location.hash = "#history";
  is("the way back from a decided job is kept with its entry in the browser's history, so Back and a reload return to the same day", /href="#history\\/2">Back to History</.test(from3), from3.slice(0, 260));
  const f2 = globalThis.fetch, bs = B.state; let drawn = 0; B.mod = {{setTheme(){{}}, attach(){{}}, setGraph(){{ drawn++; }}}}; B.err = ""; B.stale = true; els["#brain-slot"] = {{...mk(), isConnected: true, firstChild: 1}}; els["#brain-side"] = {{...mk(), contains: () => false, scrollIntoView(){{}}}}; globalThis.fetch = () => new Promise(() => {{}});
  await Promise.race([brainSync(), tick()]); const atOnce = drawn; B.busy = false; B.stale = true; globalThis.fetch = () => Promise.reject(new Error("x"));
  await brainSync(); await tick(); const keptPic = B.err === "" && B.stale === true; B.state = null; await brainSync(); const firstFail = B.err; B.mod = null; B.err = ""; await brainSync(); const noMod = B.err; globalThis.fetch = f2; B.err = ""; B.mod = null; B.state = bs; delete els["#brain-slot"]; delete els["#brain-side"];
  is("the Brain draws the picture it kept at once and reads again behind it, keeps it when that read fails, and says in its own words when the first read or the picture itself cannot load", atOnce === 1 && keptPic && firstFail === "Quarterdeck did not answer." && noMod === "Quarterdeck did not answer.", [atOnce, keptPic, firstFail, noMod]);
  X["/api/history"] = {{p: Promise.resolve(), at: Date.now(), e: "Quarterdeck did not answer."}}; location.hash = "#history"; const h0 = history_()[1]; location.hash = "#history/3"; const h3 = history_()[1]; X["/api/history"].v = {{jobs: []}}; const hk = history_()[1]; delete X["/api/history"]; location.hash = "#history";
  is("History says in its own place when the jobs that ended could not be read, once and with a way to try again, today and on an earlier day; an answer it already has stays", [h0, h3].every(h => /<h2>Jobs that ended<\\/h2><p class="st-bad">Quarterdeck did not answer\\.<\\/p>/.test(h) && /data-do="fresh"/.test(h) && !/could not be read|Reading what/.test(h)) && !/did not answer/.test(hk), [h0.slice(-260), h3.slice(-260), hk.slice(-160)]);
  {{ const a0 = D.at, z0 = process.env.TZ; process.env.TZ = "Europe/Berlin"; D.at = Date.UTC(2026, 2, 29, 22, 15) / 1000; location.hash = "#history/2"; const o = [...history_()[1].matchAll(/<option value="\\d"[^>]*>([^<]*)</g)].map(m => m[1]); D.at = a0; if(z0 === undefined) delete process.env.TZ; else process.env.TZ = z0; location.hash = "#history";
    is("the days of History are counted on the calendar: on the night the clocks change no day is named twice and none is left out", /28/.test(o[2]) && /24/.test(o[6]) && new Set(o).size === 7, o); }}
  console.log(JSON.stringify({{n: out.length, short: out.filter(x => x.length < 200).length, bad: out.filter(x => /<img/i.test(x)).map(x => x.slice(x.search(/<img/i) - 90, x.search(/<img/i) + 20)), said}}));
}})();"""
    r = subprocess.run(["node", "-"], input=stub + js.replace('"use strict";', "", 1) + tail, capture_output=True, text=True)
    got = json.loads(r.stdout) if r.returncode == 0 else {}
    ck("every page and detail draws, and text from a file, a hook or a model never becomes markup", got.get("n", 0) >= 24 and not got["short"] and not got["bad"], {k: got[k] for k in ("n", "short", "bad")} if got else r.stderr[-900:])
    ck("the page decides as it should: one row for the same work, one main button, one shell word, only GitHub links", got and not got["said"], got.get("said"))
    m = T / "brain.mjs"; m.write_text((R / "dashboard/assets/brain.js").read_text())
    ck("assets/brain.js parses as a module", subprocess.run(["node", "--check", str(m)], capture_output=True).returncode == 0)
else: print("  skip  drawing the pages: node is not installed")
print("selftest-team: " + ("FAILED" if bad else "all ok")); sys.exit(bool(bad))
PY
