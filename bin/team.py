#!/usr/bin/env python3
"""team: which agents each project has, what each is doing now and did last, and which projects depend on each other. Behind the dashboard's pages and GET /api/team.

A project that defines its own agents (.claude/agents) shows those and nothing else. Any other project shows the shared nine (team/agents), marked as set up
or not. Everything comes from records that exist already: the hook's events (bin/fleetview.py), the jobs (bin/work.py) and the registry. Nothing is guessed:
an agent whose task was not recorded says so. Labels and file text are untrusted, so they are cut, scanned for credentials, and shown as text only.
The one thing it writes is config/links.json, the owner's own yes or no to a link between two projects. Standard library only.
"""
import json
import os
import re
import shlex
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fleetview as fv                                         # noqa: E402
import home as _home                                           # noqa: E402
import outscan                                                 # noqa: E402
import projagents                                              # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
GROUPS = (("Plan", ("router", "designer")), ("Build", ("builder", "tester", "fixer", "infrastructure")), ("Check", ("reviewer", "screen-reviewer", "security")))
PLUGIN = "team@quarterdeck"
WEEK, DAY, MAX_RUNS = 7 * 86400, 86400, 400
TURN_KEPT = 8 * 3600          # a window that waits for you stays listed for a working day: silence is not an end
_cache = {}


def label(name):
    """team:screen-reviewer -> Screen reviewer"""
    n = str(name).rsplit(":", 1)[-1].replace("-", " ").replace("_", " ").strip()
    return n[:1].upper() + n[1:]


def text(s, n=80):
    return outscan.redact(" ".join(str(s or "").split()))[:n]


def roster():
    """The shared nine, in the order they work."""
    have = {a["name"]: a for a in projagents.agents_in(ROOT / "team" / "agents")}
    return [{"key": k, "name": label(k), "group": g, "what": have[k]["description"], "tools": have[k]["tools"], "model": have[k].get("model", "")} for g, ks in GROUPS for k in ks if k in have]


def _json(path):
    try:
        d = json.loads(Path(path).read_text())
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def enabled(path, user=None):
    """True when Claude Code has the shared team switched on for this folder. The nearest file that says anything decides."""
    for f in (Path(path) / ".claude" / "settings.local.json", Path(path) / ".claude" / "settings.json", Path(user or "~/.claude/settings.json").expanduser()):
        v = (_json(f).get("enabledPlugins") or {})
        if isinstance(v, dict) and PLUGIN in v:
            return v[PLUGIN] is not False
    return False


def notes(path):
    """{agent key: first sentence} from the project's .claude/team.md: what is special for that agent here."""
    try:
        f = Path(path) / ".claude" / "team.md"
        if f.is_symlink() or f.parent.is_symlink() or not f.is_file():
            return {}
        lines = f.read_text(errors="replace")[:20000].splitlines()
    except OSError:
        return {}
    out, key = {}, ""
    for ln in lines:
        m = re.match(r"^##\s+(.+?)\s*$", ln)
        if m:
            key = m.group(1).lower().replace(" ", "-")
        elif key and ln.strip() and key not in out:
            out[key] = text(ln.strip().lstrip("-* "), 160)
    return out


def sessions(sid, now):
    """The week's sessions of one source. The file is parsed again only when it has changed; ages are always counted from now."""
    f = Path(fv.EVENTS_DIR) / f"{sid}.jsonl"
    try:
        st = f.stat()
    except OSError:
        return []
    k = (str(f), st.st_mtime_ns, st.st_size)
    if _cache.get(sid, (None,))[0] != k:
        _cache[sid] = (k, fv.read_events(sid))
    return fv.build_sessions(_cache[sid][1], now, keep=WEEK, max_runs=MAX_RUNS)


def collect(now=None):
    """What view() reads: one row for every registered project or listed agent folder, with its sessions, its own agents and its notes."""
    now, reg, out = now or time.time(), _json(_home.resolve() / "config" / "projects.json"), []
    srcs = fv.load_config()["sources"]
    have = {s.get("project") or s["id"] for s in srcs if s.get("kind") == "repo-agents"}
    for name, ent in reg.items():       # a project you added is always listed, also when its folder has moved or is no git checkout
        if name not in have and isinstance(ent, dict) and ent.get("path"):
            root = Path(str(ent["path"])).expanduser()
            srcs = srcs + [{"id": name, "kind": "repo-agents", "project": name, "root": root, "agents": root / ".claude" / "agents", "gone": not root.is_dir()}]
    for s in srcs:
        if s.get("kind") != "repo-agents":
            continue
        name = s.get("project") or s["id"]
        ent = reg.get(name) if isinstance(reg.get(name), dict) else {}
        out.append({"id": s["id"], "name": name, "path": "" if s.get("gone") else str(s["root"]), "gone": str(s["root"]) if s.get("gone") else "", "about": text(ent.get("summary") or s.get("about"), 200), "repo": ent.get("repo") or s.get("repo") or "",
                    "verify": text(ent.get("verify"), 120), "protected": [text(x, 60) for x in (ent.get("forbidden_paths") or [])[:6]], "can_build": ent.get("cycle") is True and "shipwright" in (ent.get("duties") or []),
                    "own": fv.read_agents(s["agents"]), "notes": notes(s["root"]), "enabled": enabled(s["root"]), "sessions": sessions(s["id"], now)})
    return out


def _back(src, s):
    """The session's full id, when `claude --resume` in the project's folder would find it: its window is over or silent, and it began in that folder."""
    return s.get("sid", "") if s["state"] in ("ended", "quiet") and s.get("home") and s["home"] == Path(src.get("path") or "").name else ""


def _runs(src):
    """Every agent run of the week in one project, newest first. ended is None while it runs. branch: the one its window was on when it started."""
    out = []
    for s in src["sessions"]:
        for r in s["runs"]:
            out.append({"id": s["id"] + "-" + r.get("id", r["agent"]), "key": r["agent"], "who": label(r["agent"]), "task": text(r.get("task")), "started_ago": r["started_ago"],
                        "ended_ago": s["last_ago"] if r.get("lost") else r["ended_ago"], "running": r["running"], "lost": bool(r.get("lost")), "lost_why": r.get("lost_why", ""), "project": src["name"],
                        "session": s["id"], "sid": _back(src, s), "branch": text(r.get("branch") or s.get("home_branch") or s.get("branch")), "took": r.get("took")})
    return sorted(out, key=lambda r: r["started_ago"])


def _agents(src, runs, shared):
    """The project's team, the ones at work first, then the newest. Any other agent that ran here is listed after it, never mixed in."""
    last = {}
    for r in runs:
        cur = last.get(r["key"])
        last[r["key"]] = {**(r if cur is None or (r["running"] and not cur["running"]) else cur), "count": (cur["count"] if cur else 0) + 1, "live": (cur["live"] if cur else 0) + r["running"]}
    team = [{"key": a["name"], "name": label(a["name"]), "what": text(a["what"], 260), "id": a["name"], "model": text(a.get("model"), 40)} for a in src["own"]] or \
           [{**{k: a[k] for k in ("key", "name", "what", "model")}, "id": "team:" + a["key"]} for a in shared]
    when = lambda r: (not r["running"], r["started_ago"] if r["running"] else r["ended_ago"])
    rows = [{**a, "note": "" if src["own"] else src["notes"].get(a["key"], ""), "last": last.get(a["id"]), "working": bool(last.get(a["id"], {}).get("running"))} for a in team]
    rows.sort(key=lambda a: when(a["last"]) if a["last"] else (True, 1e12))
    mine = {a["id"] for a in team}
    other = [{"key": k, "name": label(k), "last": r, "working": r["running"], "count": r["count"]} for k, r in last.items() if k not in mine]
    return rows, sorted(other, key=lambda a: when(a["last"]))


def links_file():
    return _home.resolve() / "config" / "links.json"


def links(srcs, saved=None):
    """(confirmed, suggested). A suggestion quotes the line that names the other project; the owner says yes or no once."""
    names = [s["name"] for s in srcs]
    saved = saved if saved is not None else _json(links_file()).get("links") or []
    saved = [x for x in saved if isinstance(x, dict) and x.get("from") in names and x.get("to") in names]
    said = {(x["from"], x["to"]) for x in saved}
    sure = [{"from": x["from"], "to": x["to"], "why": text(x.get("why"), 80)} for x in saved if x.get("on") is True]
    maybe = []
    for s in srcs:
        lines = [s["about"]]
        for f in ("CLAUDE.md", "AGENTS.md") if s.get("path") else ():
            p = Path(s["path"]) / f
            try:
                if p.is_file() and not p.is_symlink():
                    lines += p.read_text(errors="replace")[:60000].splitlines()
            except OSError:
                pass
        for other in names:
            if other == s["name"] or len(other) < 4 or (s["name"], other) in said:
                continue
            # the other's name as a word of its own: "shop" is not found inside "shop-app", nor in this project's own path
            hit = next((ln for ln in lines if re.search(rf"(?<![\w./-]){re.escape(other)}(?![\w/-]|\.\w)", ln, re.I)), None)
            if hit:
                maybe.append({"from": s["name"], "to": other, "why": text(hit.strip().lstrip("-*#| "), 160)})
    return sure, maybe


def save_link(b, names, path=None):
    """The owner's yes or no to one link. (status, body)"""
    a, to, on, why = b.get("from"), b.get("to"), b.get("on"), b.get("why", "")
    if b.get("confirm") is not True:
        return 400, {"error": "confirm is required"}
    if a not in names or to not in names or a == to or not isinstance(on, bool) or not isinstance(why, str):
        return 400, {"error": "pick two different projects, and yes or no"}
    f = Path(path or links_file())
    rows = [x for x in _json(f).get("links") or [] if isinstance(x, dict) and (x.get("from"), x.get("to")) != (a, to)]
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps({"links": rows + [{"from": a, "to": to, "why": text(why, 80), "on": on}]}, indent=2))
    os.replace(tmp, f)
    return 200, {"ok": True}


def view(srcs, jobs, hook=None, saved_links=None, days=1, now=None):
    """The whole of what the pages show in one answer. jobs: the rows of bin/work.py. days: how far back `history` goes (0: none; it is the long list, and one page reads it).
    One meaning each: working = the runs with no end yet, Claude answering, and the jobs in progress; needs = the jobs that wait for the owner; finished = a stop was received."""
    shared, projects, working, finished, history, waiting = roster(), [], [], [], [], []
    for s in srcs:
        runs = _runs(s)
        team, other = _agents(s, runs, shared)
        mine = [j for j in jobs if j.get("project") == s["name"]]
        busy = [r for r in runs if r["running"]]
        # a session at work with no agent running is Claude itself, answering
        for x in s["sessions"]:
            if x["state"] == "working" and not any(r["session"] == x["id"] for r in busy):
                busy.append({"id": x["id"], "key": "", "who": "Claude", "task": "", "started_ago": x["state_ago"], "ended_ago": None, "running": True, "lost": False, "project": s["name"], "session": x["id"], "main": True})
            elif x["turns"] and x["state_ago"] < TURN_KEPT and (x["state"] == "idle" or x["state"] == "quiet" and not x.get("turn_open")):      # a window whose turn ended: the next move is the owner's
                waiting.append({"id": x["id"], "project": s["name"], "ago": x["state_ago"], "branch": text(x.get("home_branch") or x.get("branch")), "sid": _back(s, x)})
        working += busy
        finished += [r for r in runs if not r["running"] and not r["lost"]]
        history += [r for r in runs if days and (r["running"] or r["ended_ago"] < DAY * days)]
        projects.append({**{k: s[k] for k in ("name", "about", "repo", "verify", "protected", "can_build", "enabled")}, "own": bool(s["own"]), "agents": team, "other": other,
                         "gone": s.get("gone") or "", "path": s.get("path") or "", "cd": "cd " + shlex.quote(s["path"]) if s.get("path") else "",
                         "working": len(busy) + sum(j["group"] == "progress" for j in mine), "needs": sum(j["group"] == "needs" for j in mine), "everyone": s["notes"].get("everyone", ""),
                         "last_ago": min([x["last_ago"] for x in s["sessions"]], default=None)})
    sure, maybe = links(srcs, saved_links)
    return {"shared": shared, "projects": sorted(projects, key=lambda p: p["name"]), "working": sorted(working, key=lambda r: r["started_ago"]), "finished": sorted(finished, key=lambda r: r["ended_ago"])[:30],
            "history": sorted(history, key=lambda r: r["started_ago"])[:MAX_RUNS * max(1, days)], "at": int(now or time.time()), "waiting": sorted(waiting, key=lambda x: x["ago"]), "links": sure, "maybe": maybe, "hook": hook or {"installed": True, "labels": True, "command": ""},
            "plugin": {"add": "claude plugin marketplace add ajmujaa/quarterdeck", "install": f"claude plugin install {PLUGIN} --scope local"}}


def hook_state(settings=None):
    """Whether the hook is on, and whether that copy also records task labels."""
    from livework import hook_there, lasting, settings_path
    cmds = {}
    for ev, rows in (_json(settings or settings_path()).get("hooks") or {}).items():
        for e in rows if isinstance(rows, list) else []:
            for h in (e.get("hooks") or []) if isinstance(e, dict) else []:
                if isinstance(h, dict) and str(h.get("command") or "").endswith("fleet-hook.sh"):
                    cmds.setdefault(ev, []).append(h["command"])
    me, on = lasting(ROOT / "bin" / "fleet-hook.sh"), {ev for ev, v in cmds.items() if any(map(hook_there, v))}
    old = sorted({c for v in cmds.values() for c in v} - {me})
    cmd = ("FLEET_HOOK_REPLACE=" + shlex.quote(json.dumps(old)) + " " if old else "") + "bash " + shlex.quote(me) + " install"
    return {"installed": bool(on), "labels": "PreToolUse" in on, "command": cmd}
