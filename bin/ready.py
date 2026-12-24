#!/usr/bin/env python3
"""ready: the one checklist that says whether a project is ready for the crew, and the one thing to do next.

    bin/ready.py show PROJECT [--details]       the checklist and one "next:" line (this is `qtdeck ready PROJECT`); changes nothing
    bin/ready.py json PROJECT                   the same as JSON (the dashboard's GET /api/ready)
    bin/ready.py record-verify PROJECT CMD EXIT SECONDS SANDBOX [FIRST-LINE] [--tail-file FILE]     keep the result of one real run (bin/prove writes it)

The items, in order: scan, verify, repo, docs, agents, cycle. Each is {key, label, state, detail, action}; state is done, todo, unknown or blocked.
Only the verify command can block anything. The repo, the docs and the agents are offers, said calmly: a project with none of them is still ready for
a first ticket. Everything here comes from files in your data folder (the registry, the survey, the attach record, verify.json, a waiting docs draft,
the ticket list). Nothing is run and nothing is written, except by `record-verify`, which only keeps what `qtdeck ready PROJECT --prove` found.

state/projects/<project>/verify.json  {at, command, exit, seconds, sandbox, first_line, tail}   one real run of the verify command in the sandbox;
tail is the last 60 lines of its output (redacted by the credential scan, text only), and first_line is the line a failed run stopped at
Standard library only; no model, no network.
"""
import json
import os
import re
import shlex
import sys
import textwrap
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import survey as _survey

NODE_RUNNERS = ("npm", "pnpm", "yarn", "bun", "npx")
EXPLAIN_127 = ("the command was not found; the crew never installs dependencies: run npm install (or your install step) in the project first, "
               "or set a command that runs without one")
STATES = ("done", "todo", "unknown", "blocked")


def _clip(s, n=160):
    return " ".join(str(s).split())[:n]


def _plain_dashes(s):
    return str(s).replace(chr(0x2014), ", ").replace(chr(0x2013), "-")


# ---- what a run printed: the line that failed, the kept tail, and what to do next ---------------------------------------------------
TAIL_LINES = 60
PASS_LINE = re.compile(r"^\s*(?:(?:ok|pass|passed|skip|skipped)\b|[\u2713\u2714+] )", re.I)
FAIL_WORD = re.compile(r"\b(?:FAIL|FAILED|FAILURE|ERROR|Error|Traceback|AssertionError|not ok)\b|[\u2717\u2718]")
_CTRL = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|[\x00-\x08\x0b-\x1f\x7f]")


def plain_text(s, n=400):
    """One line of command output as text only: terminal escapes and control characters out, tabs kept as spaces, clipped."""
    return _CTRL.sub("", str(s).replace("\t", "    ").replace("\r", ""))[:n].rstrip()


def tail_lines(text, n=TAIL_LINES):
    """The last n non-blank lines of some output, as plain text, then redacted by the credential scan (which sees the whole tail at once)."""
    rows = [plain_text(ln) for ln in str(text).splitlines()]
    rows = [r for r in rows if r.strip()][-n:]
    try:
        import outscan as _os
        return _os.redact("\n".join(rows)).split("\n") if rows else []
    except Exception:
        return ["(hidden: the credential scan could not run)"] if rows else []


def failure_line(rows):
    """The line a failed run stopped at: the last line that names a failure, else the last line that is not a pass line, else the last line."""
    rows = [r for r in rows if r.strip()]
    for r in reversed(rows):
        if FAIL_WORD.search(r) and not PASS_LINE.match(r):
            return r.strip()
    for r in reversed(rows):
        if not PASS_LINE.match(r):
            return r.strip()
    return rows[-1].strip() if rows else ""


def next_step(rc, rows):
    """One sentence: what to do after a failed run. The sandbox's own refusals are named as what they are."""
    blob = "\n".join(rows)
    if rc == 127:
        return "Install what it needs in the project yourself, or set a command that runs without an install, then prove it again."
    if rc == 142 or "timed out after" in blob:
        return "It ran out of time, so set a quicker verify command (one suite, not everything) and prove that."
    if "Operation not permitted" in blob or "the sandbox refused" in blob or "Read-only file system" in blob:
        return "This command needs more than the sandbox allows, so set a verify command that only reads and tests the project's own files and prove that."
    return "Open Show the output, fix the line it stopped at, then prove it again."


# ---- a verify command the scan could not guess, found by name instead ------------------------------------------------------------------
# A repo whose tests are scripts (bin/selftest.py, bin/*.sh, scripts/test.sh, a Makefile target) has no manifest that names a test command. These are
# offered as suggestions, one click each, never set silently and never run: each is marked "not run yet". Only file names (and the Makefile's target
# names) are read. A candidate must also pass attach.VERIFY_OK, the same limit as a command typed by hand.
CAND_MAX = 6
_CAND_FILE = re.compile(r"(?:selftest|test|tests|check|run-tests|run_tests)[A-Za-z0-9_.-]*\.(?:py|sh|mjs|js)")
_CAND_SKIP = re.compile(r"(?:^|[-_.])(?:lib|helpers?|common|fixtures?|setup|config)(?:[-_.]|$)", re.I)
_CAND_RUN = {".py": "python3", ".sh": "bash", ".mjs": "node", ".js": "node"}


def verify_candidates(path):
    """[{command, why, run: False}]: up to six commands found by name in the project folder (bin/selftest*, bin/test*, scripts/test*, scripts/check*,
    test.sh and check.sh at the top, a Makefile test or check target), best first. [] when the folder cannot be read. Nothing is run."""
    import attach as _attach
    root = Path(os.path.expanduser(str(path or "")))
    out = []

    def add(cmd, why):
        if len(out) < CAND_MAX and _attach.VERIFY_OK.fullmatch(cmd) and all(o["command"] != cmd for o in out):
            out.append({"command": cmd, "why": why, "run": False})

    def names(sub):
        try:
            return sorted(n for n in os.listdir(root / sub) if (root / sub / n).is_file()) if (root / sub).is_dir() else []
        except OSError:
            return []

    def as_cmd(sub, n):
        run = _CAND_RUN.get(os.path.splitext(n)[1])
        return f"{run} {sub + '/' if sub else ''}{n}" if run else ""

    if not root.is_dir():
        return out
    for n in sorted(names("bin"), key=lambda x: (not x.startswith("selftest"), os.path.splitext(x)[0] != "selftest", x)):
        if _CAND_FILE.fullmatch(n) and not _CAND_SKIP.search(os.path.splitext(n)[0]) and (n.startswith(("selftest", "test"))):
            add(as_cmd("bin", n), f"bin/{n} is named like a test")
    for sub in ("scripts", "script"):
        for n in names(sub):
            if _CAND_FILE.fullmatch(n) and not _CAND_SKIP.search(os.path.splitext(n)[0]):
                add(as_cmd(sub, n), f"{sub}/{n} is named like a test")
    for n in names(""):
        if re.fullmatch(r"(?:test|check|run-tests|run_tests)\.(?:sh|py)", n):
            add(as_cmd("", n), f"{n} is named like a test")
    try:
        mk = next((root / m for m in ("Makefile", "makefile", "GNUmakefile") if (root / m).is_file()), None)
        text = mk.read_text(errors="replace")[:200000] if mk else ""
    except OSError:
        text = ""
    for target in ("test", "check"):
        if re.search(rf"^{target}\s*:", text, re.M):
            add(f"make {target}", f"the Makefile has a {target} target")
    return out


# ---- reading what is kept ------------------------------------------------------------------------------------------------------
def _folder(project):
    return _survey.folder(project)


def read_json(path, default=None):
    try:
        j = json.loads(Path(path).read_text())
        return j
    except (OSError, ValueError):
        return default


def registry_entry(project):
    import attach as _attach
    e = _attach.load_registry(_attach.registry_path()).get(project)
    return e if isinstance(e, dict) else None


def verify_record(project):
    j = read_json(_folder(project) / "verify.json", None)
    return j if isinstance(j, dict) else None


def docs_draft(project):
    j = read_json(_folder(project) / "docs-draft.json", None)
    return j if isinstance(j, dict) and isinstance(j.get("files"), list) else None


def attach_record(project):
    import scan as _scan
    j = read_json(_scan.profile_dir() / f"{project}.attach.json", None)
    return j if isinstance(j, dict) else None


def tickets_of(project):
    import tickets as _tk
    try:
        return _tk.load(project)
    except Exception:
        return {"tickets": [], "drafts": []}


def expand(path):
    return Path(os.path.expanduser(str(path or "")))


# ---- the pieces -----------------------------------------------------------------------------------------------------------------
def install_hint(path, verify, sv=None):
    """For a Node project whose verify command is the project's own tool and whose node_modules is absent: the sentence that says what to do. Else ''."""
    cmd = (verify or "").split()
    if not cmd or cmd[0] not in NODE_RUNNERS or not path:
        return ""
    root = expand(path)
    if not (root / "package.json").is_file() or (root / "node_modules").exists():
        return ""
    pm = next((p for p in (sv or {}).get("package_managers", []) if p in ("npm", "pnpm", "yarn", "bun")), "npm")
    return (f"{pm} has not installed this project's tools yet (no node_modules), and the crew never installs: run {pm} install first, "
            "or set a verify command that needs no install, for example --verify \"node --test\"")


def manifest_mtime(path):
    root = expand(path)
    best = 0
    for m in _survey.MANIFESTS:
        try:
            best = max(best, int((root / m).stat().st_mtime))
        except OSError:
            continue
    return best


def _scan_item(name, sv, path, preview):
    if not sv:
        return {"key": "scan", "label": "Scan", "state": "todo", "detail": "This project has not been surveyed yet.", "action": f"qtdeck attach {shlex.quote(path or '<dir>')} --apply"}
    summary = (sv.get("stack") or {}).get("summary") or "stack not recognised"
    if preview:
        return {"key": "scan", "label": "Scan", "state": "done", "detail": f"Surveyed just now: {summary}. It is saved when you apply.", "action": ""}
    if path and manifest_mtime(path) > int(sv.get("surveyed_epoch") or 0):
        return {"key": "scan", "label": "Scan", "state": "todo", "detail": f"The scan is old: a manifest changed since {sv.get('surveyed_at', 'the last survey')}.",
                "action": f"qtdeck attach {shlex.quote(path)}"}
    return {"key": "scan", "label": "Scan", "state": "done", "detail": f"{summary}. Surveyed {sv.get('surveyed_at', '')}.", "action": ""}


def _verify_item(name, entry, sv, vrec, path, preview):
    cmd = (entry or {}).get("verify", "")
    if not cmd:
        cands = [] if preview else verify_candidates(path)
        return {"key": "verify", "label": "Verify command", "state": "blocked",
                "detail": "No verify command is set, so there is nothing to prove a change with." + (f" {len(cands)} found by name, none of them run yet: pick one, then run it once to prove it." if cands else ""),
                "action": f"qtdeck attach {shlex.quote(path or '<dir>')} --verify \"<command>\" --apply", "candidates": cands}
    hint = install_hint(path, cmd, sv)
    if preview:
        return {"key": "verify", "label": "Verify command", "state": "todo", "detail": f"{cmd}. After attaching, run it once to prove it works in the sandbox." + (f" Note: {hint}." if hint else ""),
                "action": f"qtdeck ready {name} --prove"}
    if not vrec or vrec.get("command") != cmd:
        why = "It was changed since it was last proven." if vrec else "It has not been run yet."
        return {"key": "verify", "label": "Verify command", "state": "todo", "detail": f"{cmd} is set. {why}" + (f" Note: {hint}." if hint else ""),
                "action": f"Run it once to prove it: qtdeck ready {name} --prove"}
    rc, first = vrec.get("exit"), _clip(vrec.get("first_line") or "", 140)
    rows = [str(x) for x in (vrec.get("tail") or []) if isinstance(x, str)][-TAIL_LINES:]
    if rc == 0:
        return {"key": "verify", "label": "Verify command", "state": "done", "tail": rows,
                "detail": f"{cmd} ran in the sandbox and passed (exit 0, {vrec.get('seconds', 0)} s, {str(vrec.get('at', ''))[:10]}).", "action": ""}
    why = EXPLAIN_127 if rc == 127 else (first or "it printed nothing")
    step = next_step(rc, rows + [first])
    detail = f"{cmd} exited {rc} in the sandbox. " + (f"It stopped at: {first}. " if first and rc != 127 else "") + ("" if rc != 127 else f"Exit 127: {EXPLAIN_127}.")
    if rc == 127 and hint:
        detail += f" {hint[0].upper() + hint[1:]}."
    return {"key": "verify", "label": "Verify command", "state": "blocked", "detail": (detail.strip() + " " + step).strip(), "tail": rows, "next_step": step,
            "action": f"Fix it, then prove it again: qtdeck ready {name} --prove", "failed": True, "hint": why}


def _repo_item(name, entry):
    import attach as _attach
    if entry.get("repo"):
        return {"key": "repo", "label": "GitHub repo", "state": "done", "detail": f"Linked: {entry['repo']}.", "action": ""}
    return {"key": "repo", "label": "GitHub repo", "state": "todo",
            "detail": "Optional: tickets work on this computer without it. " + _attach.no_repo_sentence(name), "action": f"qtdeck repo {name}"}


def docs_branch(project):
    j = read_json(_folder(project) / "docs-branch.json", None)
    return j if isinstance(j, dict) and isinstance(j.get("branch"), str) else None


def _docs_item(name, sv, draft, branch=None, entry=None):
    if not sv:
        return {"key": "docs", "label": "Docs", "state": "unknown", "detail": "The project has not been surveyed, so its documents are not known.", "action": ""}
    miss = sv["docs"]["missing"]
    names = {"readme": "README", "architecture": "an architecture overview"}
    if draft:
        waiting = [f.get("path") for f in draft.get("files", []) if isinstance(f, dict) and f.get("path")]
        if waiting:
            return {"key": "docs", "label": "Docs", "state": "todo", "detail": f"A draft of {', '.join(waiting)} is waiting. Nothing was written to your project.",
                    "action": f"qtdeck docs {name} --apply", "draft": waiting, "missing": sorted(miss)}
    if not miss:
        return {"key": "docs", "label": "Docs", "state": "done", "detail": "A README and an architecture overview are there.", "action": "", "missing": []}
    if branch:
        where = branch["url"] if branch.get("url") else f"the branch {branch['branch']}"
        review = f"git -C {expand((entry or {}).get('path', ''))} diff {(entry or {}).get('default_branch') or 'main'}...{branch['branch']}"
        return {"key": "docs", "label": "Docs", "state": "todo", "detail": f"Drafted docs are waiting for your review in {where}. Read them and merge them yourself, then run qtdeck attach {expand((entry or {}).get('path', ''))} so the survey sees them.", "action": review,
                "branch": branch["branch"], "missing": sorted(miss)}
    return {"key": "docs", "label": "Docs", "state": "todo",
            "detail": "Missing: " + " and ".join(names[k] for k in ("readme", "architecture") if k in miss) + ". The scribe can draft " + ("it" if len(miss) == 1 else "them")
            + " from the survey; nothing is written to your project until you say so.",
            "action": f"qtdeck docs {name}", "missing": sorted(miss)}


def _decisions_item(name, sv):
    if not sv:
        return {"key": "decisions", "label": "Decisions", "state": "unknown", "detail": "The project has not been surveyed, so its decision records are not known.", "action": ""}
    recs = sv["docs"]["present"].get("decisions")
    if recs is None:
        return {"key": "decisions", "label": "Decisions", "state": "unknown", "detail": "This survey is from before decision records were checked. Attach the folder again to look.", "action": ""}
    if recs:
        where = sv["docs"]["present"].get("decisions_dir") or "docs/decisions"
        n = sv["docs"]["present"].get("decisions_count") or len(recs)
        return {"key": "decisions", "label": "Decisions", "state": "done", "detail": f"{n} decision record(s) in {where}. Every review is shown the ones that match what it touches (qtdeck records <project> checks them).", "action": ""}
    return {"key": "decisions", "label": "Decisions", "state": "todo",
            "detail": "No decision records. The logkeeper can read the code and list the decisions it implies; you pick which to keep and give the reason, and each becomes a pull request. Nothing is written to your project until you say so.",
            "action": f"qtdeck run {name} logkeeper --suggest"}


def _agents_item(name, entry, record):
    reasons = (record or {}).get("duty_reasons") or {}
    on = [d for d in entry.get("duties", [])]
    def why_on(d):
        r = reasons.get(d)
        if isinstance(r, dict) and r.get("on") and r.get("why"):
            return _clip(r["why"], 200)
        if d in ("purser", "panel", "caulker") and entry.get("cycle") is True:
            return "a cycle goes through it"
        return "turned on by you since the project was attached"
    on_rows = [{"duty": d, "why": why_on(d)} for d in on]
    sugg = [{"duty": d, "why": _clip(v.get("why", ""), 200), "command": f"qtdeck enable {name} {d}"} for d, v in sorted(reasons.items())
            if isinstance(v, dict) and v.get("suggested") and d not in on]
    detail = f"{len(on)} on: " + ", ".join(on) + "." + (f" {len(sugg)} more fit this project and are off: {', '.join(s['duty'] for s in sugg[:6])}{'...' if len(sugg) > 6 else ''}." if sugg else "")
    return {"key": "agents", "label": "Agents", "state": "done" if on else "todo", "detail": detail, "action": sugg[0]["command"] if sugg else "", "on": on_rows, "suggested": sugg}


def _cycle_item(name, entry):
    duties = entry.get("duties", [])
    ok = entry.get("cycle") is True and "shipwright" in duties
    if ok:
        if "purser" in duties and "panel" in duties:
            detail = "Allowed: a ticket can go through the purser, the dev panel and the shipwright in one go. A cycle spends model money."
        else:
            detail = "Allowed at the quick size: the shipwright builds a ticket without a plan. Switch on the purser and the panel for the standard size. A cycle spends model money."
        return {"key": "cycle", "label": "Cycles", "state": "done", "detail": detail, "action": ""}
    why = []
    if entry.get("cycle") is not True:
        why.append("it is not switched on")
    if "shipwright" not in duties:
        why.append("the shipwright is off")
    return {"key": "cycle", "label": "Cycles", "state": "todo", "detail": "Optional: a whole ticket in one go needs cycles (" + " and ".join(why) + "). A cycle spends model money, so it is on only when you say so.",
            "action": f"qtdeck enable {name} cycle"}


def build(name, entry, sv, record=None, vrec=None, draft=None, path=None, preview=False, branch=None):
    """The items, in order. `entry` is the registry entry (or the proposal's entry for a preview); nothing here reads a file but through the arguments."""
    path = path or entry.get("path", "")
    return [_scan_item(name, sv, path, preview), _verify_item(name, entry, sv, vrec, path, preview), _repo_item(name, entry),
            _docs_item(name, sv, draft, branch, entry), _agents_item(name, entry, record), _cycle_item(name, entry), _decisions_item(name, sv)]


def next_action(name, entry, items, tk=None, path=None):
    """Exactly one: {kind, text, command}. In this order: no verify command, verify unproven, verify failed, then a first ticket (or a mission)."""
    by = {i["key"]: i for i in items}
    v = by["verify"]
    path = path or entry.get("path", "")
    if v["state"] == "blocked" and not v.get("failed"):
        cmd = f"qtdeck attach {shlex.quote(path or '<dir>')} --verify \"<command>\" --apply"
        return {"kind": "set-verify", "text": f"Set a verify command: {cmd}", "command": cmd}
    if v["state"] == "todo":
        cmd = f"qtdeck ready {name} --prove"
        return {"kind": "prove", "text": f"Run it once to prove it: {cmd}", "command": cmd}
    if v.get("failed"):
        return {"kind": "fix-verify", "text": f"Fix the verify command ({_clip(v['hint'], 260)}), then prove it again: qtdeck ready {name} --prove", "command": f"qtdeck ready {name} --prove"}
    open_t = sorted((t for t in (tk or {}).get("tickets", []) if t.get("status") == "open"), key=lambda t: t.get("id", 0))
    if open_t:
        t = open_t[0]
        if by["cycle"]["state"] != "done":
            cmd = f"qtdeck enable {name} cycle"
            return {"kind": "enable-cycle", "text": f"Allow cycles so ticket {t['id']} can be built: {cmd}", "command": cmd}
        cmd = f"qtdeck cycle {name} --ticket {t['id']}" if t.get("source") != "github" else f"qtdeck cycle {name} --issue {t.get('issue')}"
        cmd += "" if {"purser", "panel"} <= set(entry.get("duties", [])) else " --size quick"        # the standard size needs both to plan a ticket
        return {"kind": "mission", "text": f"Start a mission from ticket {t['id']}: {cmd}", "command": cmd}
    cmd = f"qtdeck ticket new {name} \"<what you want built>\""
    word = "next" if (tk or {}).get("tickets") else "first"
    return {"kind": "ticket", "text": f"File your {word} ticket: {cmd}", "command": cmd}


def is_ready(items):
    by = {i["key"]: i for i in items}
    return by["verify"]["state"] == "done" and by["scan"]["state"] != "unknown"


def view(project):
    entry = registry_entry(project)
    if entry is None:
        raise ValueError(f"'{project}' is not registered (see: qtdeck projects)")
    sv = _survey.load(project)
    items = build(project, entry, sv, attach_record(project), verify_record(project), docs_draft(project), branch=docs_branch(project))
    return {"project": project, "items": items, "next": next_action(project, entry, items, tickets_of(project)), "ready": is_ready(items), "preview": False}


# ---- saying it ------------------------------------------------------------------------------------------------------------------
MARKS_UNICODE = {"done": "✓", "todo": "-", "unknown": "?", "blocked": "!"}
MARKS_ASCII = {"done": "[x]", "todo": "[ ]", "unknown": "[?]", "blocked": "[!]"}


def marks(stream=None):
    mode = os.environ.get("QUARTERDECK_MARKS", "")
    if mode in ("unicode", "ascii"):
        return MARKS_UNICODE if mode == "unicode" else MARKS_ASCII
    s = stream or sys.stdout
    try:
        return MARKS_UNICODE if s.isatty() else MARKS_ASCII
    except (AttributeError, ValueError):
        return MARKS_ASCII


def first_sentence(text, n):
    """As many whole sentences of a detail as fit in n characters; when not even the first does, the whole first sentence (the caller wraps it)."""
    t = _clip(text, 600)
    if len(t) <= n:
        return t
    parts = re.split(r"(?<=[a-z0-9\)])\. ", t)
    out = ""
    for k, part in enumerate(parts):
        cand = (out + " " if out else "") + part + ("." if k < len(parts) - 1 and not part.endswith(".") else "")
        if len(cand) > n:
            break
        out = cand
    return out or (parts[0] + ("." if len(parts) > 1 and not parts[0].endswith(".") else ""))


def _hang(head, text, width):
    """text wrapped under its own start, never one long line."""
    w = textwrap.wrap(text, max(30, width - len(head))) or [""]
    return [head + w[0]] + [" " * len(head) + x for x in w[1:]]


def item_lines(items, details=False, width=118):
    m = marks()
    out = []
    for i in items:
        text = _plain_dashes(_clip(i["detail"], 400) if details else first_sentence(i["detail"], width - 22))
        head = f"  {m[i['state']]} {i['label']:<15} "
        # a sentence longer than the line is wrapped under its own text, never cut off
        wrapped = textwrap.wrap(text, max(30, width - len(head))) or [""]
        out.append(head + wrapped[0])
        out.extend(" " * len(head) + w for w in wrapped[1:])
        if details:
            if i.get("action"):
                out.append(f"      {_plain_dashes(i['action'])}")
            for r in i.get("on", []):
                out.extend(_hang("      on   ", f"{r['duty']}: {_plain_dashes(r['why'])}", width))
            for r in i.get("suggested", []):
                out.extend(_hang("      off  ", f"{r['duty']}: {_plain_dashes(r['why'])}   ({r['command']})", width))
    return out


def lines(items, nxt, details=False, width=118):
    return item_lines(items, details, width) + ["", f"  next: {_plain_dashes(nxt['text'])}"]


def say(project, details=False):
    v = view(project)
    print(f"  {project}: {'ready for a first ticket' if v['ready'] else 'not ready yet'}")
    print("\n".join(lines(v["items"], v["next"], details)))
    return 0


def record_verify(project, command, rc, seconds, sandbox, first_line="", tail_text=""):
    d = _folder(project)
    d.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(d.parent, 0o700)
    d.mkdir(exist_ok=True)
    os.chmod(d, 0o700)
    rows = tail_lines(tail_text) if tail_text else []
    if rows and int(rc) != 0:
        first_line = failure_line(rows)             # a failed run is described by the line it stopped at, not by its first (often passing) line
    try:
        import outscan as _os
        first_line = _os.redact(first_line)
    except Exception:
        first_line = "(hidden: the credential scan could not run)"
    rec = {"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "command": command, "exit": int(rc), "seconds": int(seconds), "sandbox": sandbox,
           "first_line": _clip(first_line, 200), "tail": rows}
    _survey._atomic(d / "verify.json", json.dumps(rec, indent=2, sort_keys=True) + "\n")
    return rec


def main(argv):
    a = list(argv)
    try:
        if a[:1] == ["show"] and len(a) >= 2:
            return say(a[1], details="--details" in a[2:])
        if a[:1] == ["json"] and len(a) == 2:
            print(json.dumps(view(a[1])))
            return 0
        if a[:1] == ["record-verify"] and len(a) >= 6:
            tail = ""
            if "--tail-file" in a:
                i = a.index("--tail-file")
                tail = Path(a[i + 1]).read_text(errors="replace") if i + 1 < len(a) else ""
                a = a[:i] + a[i + 2:]
            rec = record_verify(a[1], a[2], a[3], a[4], a[5], a[6] if len(a) == 7 else "", tail)
            print(json.dumps(rec))
            return 0
    except ValueError as e:
        print(f"  {e}")
        return 2
    except OSError as e:
        from integrations import common as _common
        print("  " + _common.why_not_saved(e))
        return 1
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
