#!/usr/bin/env python3
"""qtdeck work: say what you want, watch it, answer it, decide. The whole way in a terminal, over SSH too.

  qtdeck work                                    what needs you and what is in progress, live. The keys are at the bottom of the screen
  qtdeck work "add a reset button"               draft it, show what would be built and the limit, and start only after your yes
  qtdeck work show [<id>]                        one job: its checks, what the reviewers found, the cost, the command that shows the change
  qtdeck work --json                             the same list for a script

  --project <name>   without it, the project that contains the current folder. The list shows every project when there is none
  --all              the list: every project

There is no second set of rules here. Drafting is `qtdeck ticket`, a job is a `qtdeck cycle` record, and starting, answering, stopping and
continuing are the functions the dashboard calls. card() is the one place that says what a state is called and what you can do about it; the
dashboard uses it too. With no terminal, or with NO_COLOR set, everything is printed once as plain text.
"""
import contextlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
import textwrap
import time
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import outscan                                                         # noqa: E402

CAN_GO_ON = ("failed", "stopped", "stopped-cap", "stopped-ceiling")
STEP = {"purser": "Planning", "panel": "Planning", "shipwright": "Building"}
SIZES = {"quick": "Quick: build and review.", "standard": "Standard: requirements, a plan, build and review.",
         "plan-first": "Standard, and it shows you the plan before it builds."}
ESCAPES = re.compile(r"(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b.?")


def doubt(r):
    """What the inspector is not convinced of, as one sentence, or nothing."""
    x = next((x for x in reversed(r.get("stages") or []) if isinstance(x, dict) and x.get("duty") == "inspector" and re.match("UNPROVEN|BROKEN", str(x.get("verdict") or ""))), None)
    if not x:
        return ""
    why = re.sub(r"^@\w+\s*[—-]+\s*", "", str(x.get("detail") or "")).strip(" —.")
    return ("The inspector says it is broken" if x["verdict"].startswith("BROKEN") else "The inspector is not convinced") + (f": {why}. " if why else ". ")


def card(r):
    """What one cycle record is called and what can be done with it: {group: needs | progress | done, title, body, actions}. Pure."""
    status, cost = r.get("status"), float(r.get("cost") or 0)
    final = re.split(r"\s*(?:Resume with:|To go on, |After the cap resets )", str(r.get("final") or ""))[0]          # the command: the buttons and keys do that
    final = re.sub(r"^stopped at the (?:cycle ceiling|cap): (.)", lambda m: m[1].upper(), final)                                          # the title says that
    final = re.sub(r"^no local branch: ", "Nothing was built: ", final)                                                                     # what happened, before who said what
    if status == "awaiting-review" and r.get("branch"):
        found = r.get("findings")
        final = ("" if found is None else "The surveyor found nothing wrong. " if not found else f"The surveyor has {len(found)} {'finding' if len(found) == 1 else 'findings'}. ")
        final += doubt(r)
        if any(isinstance(x, dict) and x.get("id") == "caulk1" and x.get("verdict") == "SEALED" for x in r.get("stages") or []) and not r.get("pr"):
            final += "What it found first was fixed in a second commit. "
        final += "No test came with it. " if r.get("untested") is True else ""
        final += f"It is on the pull request {r['pr']}." if r.get("pr") else f"It is on the local branch {r['branch']}. Nothing was pushed."
    q = r.get("question") if status == "needs-human" and isinstance(r.get("question"), dict) else None
    if status == "running":
        now = next((x for x in r.get("stages") or [] if isinstance(x, dict) and x.get("state") == "running"), None)
        title = STEP.get(now.get("duty"), "Reviewing") if now else "Working"
        return {"group": "progress", "title": title, "body": f"{now.get('title')} is at work." if now else "The next step is starting.", "actions": ["stop"]}
    if q:
        return {"group": "needs", "title": "Check the plan" if q.get("stage") == "plan" else f"The {q.get('stage')} asks you", "body": str(q.get("text") or "")[:2000], "actions": ["answer"]}
    n = re.match(r"(\d+) finding", final)
    title = {"awaiting-review": "Ready for you", "needs-human": f"{n[1]} {'finding' if n[1] == '1' else 'findings'} still open" if n else "Needs you",
             "stopped-ceiling": f"Reached your limit at ${cost:.2f}", "stopped-cap": "Reached today's limit", "stopped": "You stopped it", "failed": "Failed",
             "nothing": "Nothing needed changing", "report-only": "Report only"}.get(status, str(status))
    return {"group": "done" if status in ("nothing", "report-only") else "needs", "title": title, "body": final or "No reason was recorded.",
            "actions": ["continue"] if status in CAN_GO_ON and r.get("apply") is True else []}


def short(r):
    """The one line under a job's title in the list, or nothing when the title says it all. The whole text is one click away."""
    c, s = card(r), r.get("status")
    if s in ("stopped", "stopped-cap", "stopped-ceiling"):
        return ""
    if s != "awaiting-review":
        return c["body"]
    n, d, pr = r.get("findings"), doubt(r), re.search(r"/pull/(\d+)", str(r.get("pr") or ""))
    return " · ".join(x for x in (f"Pull request #{pr[1]}" if pr else "", "" if n is None else f"{len(n) or 'No'} {'finding' if len(n) == 1 else 'findings'}",
                                  "The inspector says it is broken" if "broken" in d[:35] else "Not proven" if d else "", "No test" if r.get("untested") is True else "") if x)


def plain(text):
    """Text from a model, an issue or a file, safe to print: no escape sequence, no control or direction character, no credential."""
    text = ESCAPES.sub("", str(text)).replace("\r\n", "\n").replace("\t", " ")
    return outscan.redact("".join(c for c in text if c == "\n" or unicodedata.category(c)[0] != "C"))


def shown(text):
    """A diff for a person to judge, with every line of it. A control or direction character is written out as <U+001B> and never dropped:
    dropping a terminal escape once hid every line after it from the review, while the merge still took them. A credential is still replaced."""
    return outscan.redact("".join(c if c in "\n\t" or unicodedata.category(c)[0] != "C" else f"<U+{ord(c):04X}>" for c in str(text).replace("\r\n", "\n")))


def one_line(text):
    return " ".join(plain(text).split())


def job(r):
    return f"ticket #{r['ticket']}" if isinstance(r.get("ticket"), int) else f"#{r.get('issue')}"


def row(r):
    c = card(r)
    return {"id": r.get("id"), "project": r.get("project"), "ticket": r.get("ticket"), "issue": r.get("issue"), "title": one_line(r.get("title") or job(r)), "status": r.get("status"),
            "group": c["group"], "says": one_line(c["title"]), "detail": one_line(c["body"]), "short": one_line(short(r)), "actions": c["actions"] + (["diff"] + ([] if r.get("pr") else ["remove"]) if r.get("status") == "awaiting-review" and r.get("branch") else []) + (["hide"] if c["group"] == "needs" and r.get("status") != "awaiting-review" else []), "cost": round(float(r.get("cost") or 0), 2),
            "limit": (r.get("budget") or {}).get("ceiling"), "started": r.get("started"), "branch": r.get("branch"), "pr": r.get("pr"),
            "plan": [{k: one_line(x.get(k) or "") for k in ("title", "do")} for x in ((r.get("question") or {}).get("plan") or [])[:20]] if "answer" in c["actions"] else [],
            "steps": [{"title": one_line(s.get("title") or ""), "state": one_line(s.get("state") or ""), "says": one_line(s.get("verdict") or s.get("state") or ""), "cost": round(float(s.get("cost") or 0), 2)}
                      for s in (r.get("stages") or [])[:30] if isinstance(s, dict) and s.get("state") not in ("skipped", "would")]}


def dash():
    import dashboard           # the functions behind its buttons; importing it starts nothing
    return dashboard


def settled(r):
    """How a finished job was decided, in words, or "" when it still waits for you. A pull request that was merged or closed: the scheduled pass asks GitHub."""
    if r.get("status") != "running" and r.get("pr_state") in ("merged", "closed"):
        return "Merged" if r["pr_state"] == "merged" else "Closed without merging"
    if r.get("status") != "awaiting-review" or not r.get("branch") or r.get("pr"):          # with a pull request, GitHub says when it is decided
        return ""
    if r.get("discarded"):
        return "Discarded"
    ent = dash().read_json(dash().PROJECTS_FILE, {}).get(r.get("project")) or {}
    key = (os.path.expanduser(str(ent.get("path") or "")), "refs/heads/" + r["branch"], str(ent.get("default_branch") or "main"))
    at, how = _git_said.get(key, (0.0, ""))
    if time.time() - at >= GIT_TTL:
        how = _git_says(*key)
        _git_said[key] = (time.time(), how)
    return how


def _git_says(path, branch, base):
    import safegit
    try:
        if safegit.run(path, "rev-parse", "--git-dir", capture_output=True).returncode:
            return ""
        if safegit.run(path, "show-ref", "--verify", "-q", branch, capture_output=True).returncode == 1:
            return "Branch removed"
        return "Merged" if safegit.run(path, "merge-base", "--is-ancestor", branch, base, capture_output=True).returncode == 0 else ""
    except (OSError, safegit.Untrusted, subprocess.SubprocessError):
        return ""


HISTORY_MAX = 100
GIT_TTL = 0.0          # how many seconds what git said of a branch may be used again. The dashboard sets 15: its pages ask every 5 seconds, and one answer is up to three git processes
_git_said = {}


def history():
    """The jobs that are over, newest first, each with how it ended (`outcome`): decided, put away, or nothing to do. The newest HISTORY_MAX jobs are looked at."""
    away, out = dash().load_dismissed(), []
    for r in records()[:HISTORY_MAX]:
        x = row(r)
        how = "" if x["group"] == "progress" else settled(r) or ("Put away" if f"cycle:{r['id']}" in away else x["says"] if x["group"] == "done" else "")
        if how:
            out.append({**x, "outcome": how, "finished": r.get("finished") or r.get("started")})
    return out


def records(project=None):
    """The newest record of every job, newest first."""
    d, seen, out = dash(), set(), []
    locks = d.running_locks()
    files = sorted(d.CYCLES.glob("cyc-*.json"), key=lambda f: f.stat().st_mtime, reverse=True) if d.CYCLES.is_dir() else []
    for f in files:
        r = d.cycle_record(f.stem, locks)
        if not r or r.get("apply") is not True or (project and r.get("project") != project) or d.cycle_lock_name(r) in seen:
            continue
        seen.add(d.cycle_lock_name(r))
        out.append(r)
    return out


def rows(project=None):
    """What needs you, then what is in progress. The 20 newest jobs are looked at: older ones are on `qtdeck cycle --status`."""
    away = dash().load_dismissed()                          # what you put away here or dismissed on the dashboard
    got = [row(r) for r in records(project)[:20] if (r.get("status") == "running" or f"cycle:{r['id']}" not in away) and not settled(r)]
    return ordered(got)


def ordered(got):
    return [x for x in got if x["group"] == "needs"] + [x for x in got if x["group"] == "progress"]


# ---- the text of one job, and of the list ----------------------------------------------------------------------------------------------
def wrap(text, width, indent="  "):
    return [ln for part in plain(text).splitlines() for ln in textwrap.wrap(part, width - 1, initial_indent=indent, subsequent_indent=indent) or [""]]


def show_text(r, width=80):
    """One job, as lines. A command is never broken over two lines, so it can be copied."""
    import tickets
    x, c, t = row(r), card(r), None
    if isinstance(r.get("ticket"), int):
        with contextlib.suppress(tickets.TicketError):
            t = tickets.get(r["project"], r["ticket"])
    out = wrap(x["title"], width, "") + wrap(f"{x['project']}, {job(r)}, {x['id']}", width, "") + ["", x["says"]]
    ready = r.get("status") == "awaiting-review" and r.get("branch") and not r.get("pr")
    out += wrap(c["body"], width)
    if t:
        out += ["", "Acceptance checks"] + [ln for a in t["acceptance"] for ln in wrap("- " + a, width)]
    if r.get("stages"):
        out += ["", "Steps"]
        for s in r["stages"]:
            if s.get("state") not in ("skipped", "would", "pending", "waiting"):
                out += wrap(f"{s.get('title')}: {s.get('verdict') or s.get('state')}  ${float(s.get('cost') or 0):.2f}", width)
                if s.get("detail") and (s.get("state") == "failed" or s.get("duty") in ("surveyor", "inspector")):
                    out += wrap(s["detail"], width, "    ")
    if r.get("checks"):
        out += ["", "The project's checks"] + [ln for k in checks(r) for ln in wrap(f"{k['command']}: {k['before']} before, {k['after']} after", width)]
    if r.get("findings"):
        out += ["", "What the reviewers found"] + [ln for f in r["findings"] for ln in wrap(f"[{f.get('severity')}] {f.get('file')}:{f.get('line')}  {f.get('title')}", width)]
    out += ["", f"Cost  ${x['cost']:.2f}" + (f" of ${float(x['limit']):.2f}" if x["limit"] else "")]
    if r.get("pr"):
        out += ["Pull request", "  " + one_line(r["pr"])]
    if ready:
        out += ["Keep it", "  " + one_line(tickets.review_command(r["project"], r["branch"], "merge"))]
    nxt = {"answer": f'qtdeck cycle --answer {x["id"]} "<your answer>"', "stop": f"qtdeck cycle --stop {x['id']}",
           "diff": one_line(r.get("review") or tickets.review_command(r["project"], r["branch"])) if ready else "",
           "continue": f"qtdeck cycle --resume {x['id']}" + (" --limit <dollars>" if r.get("status") == "stopped-ceiling" else "")}
    for a in x["actions"]:
        if a in nxt:
            out += [{"diff": "See the change"}.get(a, a.capitalize()), "  " + nxt[a]]
    return out


def spend_line(spent, budget):
    """$X.XX of $Y.YY today, or $X.XX today. Pure."""
    if budget is not None:
        return f"${spent:.2f} of ${budget:.2f} today"
    return f"${spent:.2f} today"


def list_text(got, width=80, spent=None, budget=None):
    out = []
    for group, head in (("needs", "Needs you"), ("progress", "In progress")):
        mine = [x for x in got if x["group"] == group]
        if mine:
            out += [head]
        for x in mine:
            out += wrap(x["title"], width) + wrap(f"{x['says']}. {x['detail'][:300]}", width, "    ") + wrap(f"{x['project']}, ${x['cost']:.2f}, {x['id']}", width, "    ") + [""]
    if spent is not None:
        base = out or ["Nothing needs you and nothing is in progress.", "", 'Say what you want built:  qtdeck work "add a reset button"', ""]
        return base + [spend_line(spent, budget)]
    return out or ["Nothing needs you and nothing is in progress.", "", 'Say what you want built:  qtdeck work "add a reset button"']


KEYS = {"answer": "a answer", "stop": "s stop", "continue": "c continue", "diff": "d see the change", "hide": "x put away", "remove": "r throw away"}


def page(jobs, projects, store, estimate, shown=lambda x: x):
    """What the dashboard's Work page shows (GET /api/jobs), as plain data. `jobs`: rows(). `store(project)`: its tickets and drafts. `estimate(project)`: what a
    job costs there. `shown`: the credential scan. A project is `on` when a job may be built there."""
    out = {"jobs": jobs, "projects": [], "drafts": [], "next": []}
    for name, e in projects.items():
        duties = e.get("duties") or []
        on = e.get("cycle") is True and "shipwright" in duties
        out["projects"].append({"name": name, "on": on, "full": {"purser", "panel"} <= set(duties)})
        if on:
            s = store(name)
            out["drafts"] += [{**shown(x), "project": name, "estimate": estimate(name)} for x in s["drafts"]]
            out["next"] += [{"project": name, "id": t["id"], "title": shown(t["title"])} for t in s["tickets"] if t.get("source") == "local" and t.get("status") == "open"]
    return out


def begin(project, did, size=None, checks=None):
    """Put a draft's tickets on the list and start a job for the first one. The draft goes only once the job has started, so nothing paid for is lost."""
    import tickets
    if checks is not None:
        tickets.draft_set_acceptance(project, did, 0, checks)
    want = tickets.draft_get(project, did)["tickets"]
    t = tickets.local_add(project, want)[0]
    if t["status"] == "open" and t["acceptance"] != want[0]["acceptance"]:          # already on the list from an earlier try: the checks shown last are the ones that count
        tickets.update(project, t["id"], acceptance=want[0]["acceptance"])
    got = dash().start_cycle(project, None, True, t["id"], size)
    tickets.draft_remove(project, did)
    return got


def frame(got, w, h, sel, project=None, opened=None, top=0, note=""):
    """The live view as [(text, style)], at most h lines of less than w columns. Pure: what is drawn is what is tested."""
    fit = lambda s: s if len(s) < w else s[:w - 4] + "..."
    acts = (opened or (got[sel] if got else {})).get("actions") or []
    keys = "   ".join([*(["up/down scroll"] if opened else ["enter open"] if got else []), *(KEYS[a] for a in acts), "q back" if opened else "q quit"])
    if opened:
        body = [(t, "") for t in opened["lines"][top:top + h - 4]]
    else:
        body, at, last = [], 0, None
        for i, x in enumerate(got):
            if x["group"] != last:
                body += ([("", "")] if last else []) + [("Needs you" if x["group"] == "needs" else "In progress", "head")]
                last = x["group"]
            if i == sel:
                at = len(body)
            cost = f"${x['cost']:.2f}"
            where = "" if project else x["project"] + "  "
            room = max(4, w - 6 - len(cost) - len(where))
            name = x["title"] if len(x["title"]) <= room else x["title"][:room - 3] + "..."
            body += [(("> " if i == sel else "  ") + name + "  " + where + cost, "sel" if i == sel else ""), ("    " + f"{x['says']}. {x['detail']}", "dim")]
        if not got:
            body = [(t, "") for t in list_text([])]
        start = max(0, min(at - (h - 4) // 2, len(body) - (h - 4)))
        body = body[start:start + h - 4]
    lines = [("Quarterdeck work, " + (project or "all projects"), "head"), ("", ""), *body]
    lines += [("", "")] * (h - 2 - len(lines)) + [(note, "head"), (keys, "dim")]
    return [(fit(t), st) for t, st in lines]


# ---- what you can do. Each asks on the plain screen, where a line can be edited, and says how it went --------------------------------------
def ask(prompt):
    try:
        return input(prompt).strip()
    except EOFError:
        print()
        return ""


def place(r):
    """(the project's folder, its registry entry) of a job. Raises when git must not run there."""
    import safegit
    ent = dash().read_json(dash().PROJECTS_FILE, {}).get(r.get("project")) or {}
    path = os.path.expanduser(str(ent.get("path") or ""))
    if not path or safegit.refusal(path):
        raise ValueError(safegit.refusal(path) if path else "the project is not registered any more")
    return path, ent


def base_of(r):
    return str(r.get("review") or "").rsplit(" ", 1)[-1].split("...")[0]


def tip(path, branch):
    import safegit
    return safegit.run(path, "rev-parse", "--verify", "-q", "refs/heads/" + str(branch) + "^{commit}", capture_output=True, text=True).stdout.strip()


def diff_text(r, head=None, *more):
    """The change on the job's local branch, as git prints it. The branch and its base are the ones on the record; the project's git settings are not trusted
    (bin/safegit.py). `head`: this commit instead of wherever the branch is now."""
    import safegit
    path, _ = place(r)
    span = str(r.get("review") or "").rsplit(" ", 1)[-1]
    if not re.fullmatch(r"[\w./-]+\.\.\.[\w./-]+", span) or span.startswith("-"):
        raise ValueError("the record does not name the change")
    if head:
        span = base_of(r) + "..." + head
    p = safegit.run(path, "-c", "core.quotepath=false", "diff", "--no-ext-diff", "--no-textconv", "--no-color", *more, span, "--", capture_output=True, text=True, errors="replace")
    if p.returncode:
        raise ValueError(one_line(p.stderr) or "git could not show the change")
    return p.stdout


def see(r):
    """The change, in git's own pager."""
    text = diff_text(r)
    subprocess.run(shlex.split(os.environ.get("PAGER") or "less"), input=shown(text) or "The branch holds no change.\n", text=True, env={**os.environ, "LESS": "-S"})


FILES_MAX, PATCH_MAX = 100, 40_000


def files(text):
    """A diff, file by file: [{path, add, del, patch, cut}] and how many more there are. Plain text only: an escape code is written out, not obeyed and not dropped, and nothing that looks like a key."""
    parts = re.split(r"^(?=diff --git )", text, flags=re.M)[1:]
    out = []
    for p in parts[:FILES_MAX]:
        head, at, body = p.partition("\n@@")
        name = re.search(r"^\+\+\+ b/(.*)$", head, re.M) or re.search(r"^--- a/(.*)$", head, re.M) or re.match(r"diff --git a/.* b/(.*)", head)
        lines = (at[1:] + body).splitlines()
        patch = (at[1:] + body if at else "\n".join(head.splitlines()[1:])).rstrip("\n").expandtabs(4)
        out.append({"path": one_line(name[1]) if name else "a file", "add": sum(x[:1] == "+" for x in lines), "del": sum(x[:1] == "-" for x in lines),
                    "patch": shown(patch[:PATCH_MAX]), "cut": len(patch) > PATCH_MAX})
    return out, max(0, len(parts) - FILES_MAX)


def checks(r):
    """The project's own checks before the change and after it, in words. Empty for a job from before this was recorded."""
    def say(rc):
        return "not run" if rc is None else "passed" if rc == 0 else "command not found" if rc == 127 else f"failed (exit {rc})"
    return [{"command": one_line(c.get("cmd") or c.get("name")), "before": say(c.get("before")), "after": say(c.get("after")), "ok": c.get("after") == 0,
             "refused": c.get("refused") is True} for c in r.get("checks") or [] if isinstance(c, dict)]


def decide(r, text="", head="", acceptance=(), pr=None, repo="", outcome=""):
    """Everything the Decide view shows of one job, as plain data. `text`: the diff at `head`. `pr`: what GitHub says of its pull request.
    `outcome`: how it was decided already (settled()), or "": a job that is merged, discarded or whose branch is gone is shown, and nothing is offered for it. Pure."""
    import tickets
    got, more = files(text)
    local = bool(head and r.get("branch")) and not r.get("pr") and r.get("status") == "awaiting-review" and not outcome          # no commit to show: the branch is gone, and nothing is offered for it
    v = {**row(r), **({"group": "done", "says": one_line(outcome), "detail": "This job is decided. Nothing waits for you.", "actions": []} if outcome else {})}
    return {**v, "outcome": one_line(outcome), "files": got, "more_files": more, "head": head, "moved": bool(local and r.get("head") and head and head != r["head"]), "checks": checks(r),
            "acceptance": [one_line(a) for a in acceptance], "pr_info": pr, "can_open_pr": bool(local and repo), "no_repo": bool(local and not repo),
            "merge": one_line(tickets.review_command(r["project"], r["branch"], "merge")) if local else "",
            "findings": [{**{k: one_line(f.get(k)) for k in ("severity", "file", "line", "title")}, "body": plain(f.get("body") or "")[:4000]} for f in r.get("findings") or [] if isinstance(f, dict)]}


def throw_away(r):
    """Delete the branch of a job, only when it is exactly what the crew built. Returns the command that brings it back."""
    import safegit
    import tickets
    path, _ = place(r)
    branch, head = str(r.get("branch") or ""), str(r.get("head") or "")
    if r.get("pr") or not head or tip(path, branch) != head:
        raise ValueError("left alone: the branch is not exactly what the crew built")
    p = safegit.run(path, "branch", "-D", "--", branch, capture_output=True, text=True)          # git itself refuses a branch that is checked out
    if p.returncode:
        raise ValueError(one_line(p.stderr) or f"git could not delete {branch}")
    if isinstance(r.get("ticket"), int):
        with contextlib.suppress(tickets.TicketError):                       # a ticket you removed meanwhile: the branch is gone all the same, and the way back is what matters
            tickets.update(r["project"], r["ticket"], status="open", branch=None)
    f = dash().CYCLES / f"{r['id']}.json"
    dash().write_json(f, {**dash().read_json(f, {}), "discarded": True})
    return f"git -C {shlex.quote(path)} branch {branch} {head[:12]}"


def open_pr(r, head):
    """The owner's click: push the job's branch, at the commit they were shown, and open a pull request for it. Never the default branch, never a force push,
    and nothing leaves when a line of the change, its message or the text looks like a credential. Returns the pull request's address."""
    import safegit
    import tickets
    path, ent = place(r)
    repo, base, branch = str(ent.get("repo") or ""), str(ent.get("default_branch") or "main"), str(r.get("branch") or "")
    if r.get("status") != "awaiting-review" or r.get("pr") or not branch:
        raise ValueError("this job has no local branch waiting for you")
    if not repo:
        raise ValueError(f"{r['project']} has no GitHub repository yet. See: qtdeck repo {r['project']}")
    if branch == base or not safegit.valid_branch(branch) or not safegit.valid_branch(base):
        raise ValueError("only a branch of its own can become a pull request")
    if not re.fullmatch(r"[0-9a-f]{40}", str(head)) or tip(path, branch) != head:
        raise ValueError("the branch changed since this page was drawn. Look at it again first")
    t = {}
    if isinstance(r.get("ticket"), int):
        with contextlib.suppress(tickets.TicketError):
            t = tickets.get(r["project"], r["ticket"])
    title = one_line(r.get("title") or branch)[:200]
    ran = "\n".join(f"- `{c['command']}`: {c['before']} before, {c['after']} after" for c in checks(r)) or "- No checks are recorded for it."
    body = "\n\n".join(x for x in (t.get("body"), "\n".join("- " + a for a in t.get("acceptance") or []),
                                   "---\n<!-- quarterdeck:v1 duty=shipwright -->\nBuilt by the Quarterdeck shipwright and opened by a person. Checks run on this machine:\n" + ran) if x)
    leaving = "\n".join(x[1:] for x in diff_text(r, head, "--text").splitlines() if x[:1] == "+")          # --text: a file marked binary is read too
    log = safegit.run(path, "log", "--format=%B", f"{base_of(r)}..{head}", "--", capture_output=True, text=True, errors="replace").stdout
    if outscan.scan_text("\n".join((title, body, branch, log))) or outscan.scan_text(leaving):
        raise ValueError("nothing was sent: something in the change or its text looks like a credential")
    ae = safegit.run(path, "log", "--format=%ae%n%ce", f"{base_of(r)}..{head}", "--", capture_output=True, text=True, errors="replace")
    if ae.returncode:
        raise ValueError("nothing was sent: the authors of the commits could not be read")
    if "quarterdeck@localhost" in ae.stdout.split():
        raise ValueError("nothing was sent: a commit is credited to quarterdeck@localhost, which is not a real address. Set git user.name and user.email in that folder, then correct the author of the commit")
    p = safegit.run(path, "push", "origin", f"{head}:refs/heads/{branch}", capture_output=True, text=True, timeout=180)
    if p.returncode:
        raise ValueError("the push failed: " + (one_line(p.stderr)[-300:] or "git gave no reason"))
    p = subprocess.run([dash().gh_bin(), "pr", "create", "-R", repo, "--base", base, "--head", branch, "--title", title, "--body", body], capture_output=True, text=True, timeout=90)
    url = re.search(r"https://github\.com/[\w.-]+/[\w.-]+/pull/(\d+)", p.stdout + p.stderr)           # gh names the one that is there already, too
    if not url:
        raise ValueError("the branch is on GitHub, but the pull request was not opened: " + (one_line(p.stderr)[-300:] or "gh gave no reason"))
    f = dash().CYCLES / f"{r['id']}.json"
    dash().write_json(f, {**dash().read_json(f, {}), "pr": url[0], "prnum": int(url[1])})
    return url[0]


def act(name, r):
    d, cid = dash(), r["id"]
    if name == "diff":
        return see(r)
    if name == "remove":
        branch, head = str(r.get("branch") or ""), str(r.get("head") or "")
        if not head or tip(place(r)[0], branch) != head:                  # said before the question, and checked again after it
            raise ValueError("left alone: the branch is not exactly what the crew built")
        if ask(f"Throw away the branch {branch} and what was built on it? [y/N] ").lower() not in ("y", "yes"):
            return ""
        print(f"Thrown away. The ticket is open again. To undo:\n  {throw_away(r)}")
        ask("Press Enter to go back. ")
        return "Thrown away."
    if name == "hide":
        print("It leaves this list. The branch, the ticket and the record stay; the dashboard can bring it back.")
        return ask("Put it away? [y/N] ").lower() in ("y", "yes") and d.mission_action({"id": "cycle:" + cid, "action": "dismiss"}) and "Put away."
    print("\n".join(["", *wrap(row(r)["title"], 80, ""), *wrap(card(r)["body"], 80), ""]))
    if name == "answer":
        text = ask("Your answer (empty: not now): ")
        return text and d.answer_cycle(cid, text, True) and "Answered. It goes on."
    if name == "stop":
        if ask("Stop it? What is finished is kept, and you can continue later. [y/N] ").lower() not in ("y", "yes"):
            return ""
        print("Stopping. This can take a few seconds.")
        return d.stop_cycle(cid, True) and "Stopped."
    limit = None
    if r.get("status") == "stopped-ceiling":
        limit = ask(f"New limit in dollars for this job (it was ${float((r.get('budget') or {}).get('ceiling') or 0):.2f}; empty: not now): ").lstrip("$")
        if not limit:
            return ""
    elif ask("Continue? Finished steps are not repeated. It spends money. [y/N] ").lower() not in ("y", "yes"):
        return ""
    return d.continue_cycle(cid, True, limit) and "It goes on."


def live(project, sel_id=None):
    import curses

    def ui(scr):
        nonlocal sel_id
        curses.curs_set(0)
        curses.use_default_colors()
        scr.timeout(200)
        style = {"": 0, "head": curses.A_BOLD, "sel": curses.A_REVERSE, "dim": curses.A_DIM}
        got, at, open_id, top, note, spend_sum, opened = [], 0.0, None, 0, "", "", None
        begun = time.time()
        while True:
            h, w = scr.getmaxyx()
            if time.time() - at > 1.5:
                got, at = rows(project), time.time()
                _d = dash()
                spend_sum = spend_line(_d.spent_today(), _d.daily_budget())
                r = _d.cycle_record(open_id, _d.running_locks()) if open_id else None
                opened = {**row(r), "lines": show_text(r, w)} if r else None
            sel = next((i for i, x in enumerate(got) if x["id"] == sel_id), 0)
            if sel or not sel_id or time.time() - begun > 5:          # a job started a moment ago may not be on the list yet
                sel_id = got[sel]["id"] if got else None
            if opened:
                top = max(0, min(top, len(opened["lines"]) - (h - 4)))
            scr.erase()
            for y, (text, st) in enumerate(frame(got, w, h, sel, project, opened, top, note or spend_sum)[:h]):
                with contextlib.suppress(curses.error):           # a window smaller than one line
                    scr.addnstr(y, 0, text, max(1, w - 1), style[st])
            scr.refresh()
            k = scr.getch()
            if k == -1:
                continue
            note = ""
            if k in (ord("q"), 27):
                if not open_id:
                    return
                open_id, opened = None, None
            elif k in (curses.KEY_DOWN, ord("j")) or k in (curses.KEY_UP, ord("k")):
                step = 1 if k in (curses.KEY_DOWN, ord("j")) else -1
                if open_id:
                    top = max(0, top + step)
                elif got:
                    sel_id = got[max(0, min(len(got) - 1, sel + step))]["id"]
            elif k in (curses.KEY_NPAGE, ord(" "), curses.KEY_PPAGE) and open_id:
                top = max(0, top + (h - 5) * (-1 if k == curses.KEY_PPAGE else 1))
            elif k in (10, 13, curses.KEY_ENTER, ord("o")) and not open_id and sel_id:
                open_id, top, at = sel_id, 0, 0.0
            elif k in (ord("a"), ord("s"), ord("c"), ord("d"), ord("x"), ord("r")):
                name, now = {"a": "answer", "s": "stop", "c": "continue", "d": "diff", "x": "hide", "r": "remove"}[chr(k)], opened or (got[sel] if got else None)
                if now and name in now["actions"]:
                    curses.def_prog_mode()
                    curses.endwin()
                    try:
                        note = act(name, dash().cycle_record(now["id"], dash().running_locks())) or ""
                    except KeyboardInterrupt:
                        print()
                    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as e:
                        note = "Not done: " + one_line(e)
                    curses.reset_prog_mode()
                    curses.flushinp()
                    scr.clear()
                    at = 0.0
    try:
        curses.wrapper(ui)
    except curses.error:                       # a terminal that cannot do this: the list, once
        _d = dash()
        print("\n".join(list_text(rows(project), spent=_d.spent_today(), budget=_d.daily_budget())))
    except KeyboardInterrupt:
        pass


# ---- a sentence, a draft, your yes, a job ---------------------------------------------------------------------------------------------------
def _edit_first_ticket_checks(project, dr):
    """Open $VISUAL/$EDITOR/vi to edit ticket 1's acceptance checks. Returns "" on success (dr updated in-place) or an error string."""
    import tickets as _tk
    editor_cmd = shlex.split(os.environ.get("VISUAL") or os.environ.get("EDITOR") or "vi")
    fd, tmppath = tempfile.mkstemp(suffix=".txt", prefix="qtdeck-checks-")
    try:
        with os.fdopen(fd, "w") as f:
            f.write("\n".join(dr["tickets"][0]["acceptance"]) + "\n")
        try:
            subprocess.run(editor_cmd + [tmppath])
        except (OSError, subprocess.SubprocessError) as e:
            return f"Could not open editor: {one_line(e)}."
        try:
            raw = Path(tmppath).read_text().splitlines()
        except OSError as e:
            return f"Could not read the temp file: {one_line(e)}."
    finally:
        with contextlib.suppress(OSError):
            os.unlink(tmppath)
    lines = [ln for ln in raw if ln.strip()]
    if not lines:
        return "At least one check is required; the checks are unchanged."
    try:
        new_checks = _tk.draft_set_acceptance(project, dr["id"], 0, lines)
    except _tk.TicketError as e:
        return f"The checks are unchanged: {e}."
    dr["tickets"][0]["acceptance"] = new_checks
    return ""


def start(project, words, screen):
    import tickets
    d = dash()
    ent = d.read_json(d.PROJECTS_FILE, {})[project]
    duties = ent.get("duties") or []
    if ent.get("cycle") is not True or "shipwright" not in duties:       # before anything is spent
        return fail(f"{project} does not allow this yet. Switch it on with: qtdeck enable {project} cycle", 1)
    if d.over_budget():
        return fail(f"today's limit is reached: ${d.spent_today():.2f} of ${d.daily_budget():.2f}", 1)
    request = tickets.check_request(" ".join(words))
    before = {x["id"] for x in tickets.drafts(project)}
    print(f"Drafting for {project}. This takes about a minute and costs a few cents.", flush=True)
    p = subprocess.run(tickets.argv_new(project), input=request, capture_output=True, text=True)
    dr = next((x for x in tickets.drafts(project) if x["id"] not in before), None)
    if not dr:
        return fail("no draft came back. " + one_line((p.stderr.strip() or p.stdout.strip() or "no reason was given").splitlines()[-1]), 1)
    n, est = len(dr["tickets"]), d.cycle_estimate(project)
    full = {"purser", "panel"} <= set(duties)
    size = "quick" if n == 1 or not full else "standard"
    note = ""
    while True:
        for i, t in enumerate(dr["tickets"], 1):
            print("\n".join(["", *wrap((f"{i}. " if n > 1 else "") + t["title"], 80, ""), *wrap(t["body"], 80), "  Done when", *[ln for a in t["acceptance"] for ln in wrap("- " + a, 80, "    ")]]))
        if note:
            print(note)
            note = ""
        plan = SIZES[size]
        cost = f"{project}'s jobs have cost ${est['min']:.2f} to ${est['max']:.2f}." if est["basis"] == "own" else "The first measured job cost about $7."
        limit = f"Stops at ${est['ceiling']:.2f}" + (f", and can stop from about ${est['stops_from']:.2f}" if est["stops_from"] < est["ceiling"] else "") + "."
        print("\n".join(["", *wrap(plan, 80), *wrap(f"{limit} {cost}", 80), *wrap("It builds on a new local branch. Nothing is pushed or merged.", 80), *(wrap(f"It starts with ticket 1. The other {n - 1} stay on the list.", 80) if n > 1 else []), ""]))
        a = ask("Start? [y] yes" + ("  [s] another size" if full else "") + "  [e] edit checks  [n] keep the draft: ").lower()
        if a == "s" and full:
            size = [*SIZES, *SIZES][[*SIZES].index(size) + 1]
        elif a in ("y", "yes"):
            break
        elif a == "e":
            note = _edit_first_ticket_checks(project, dr)
        else:
            print(f"Nothing was started. The draft is kept. To put it on the list:\n  qtdeck ticket file {project} {dr['id']} --local --apply")
            return 0
    got = begin(project, dr["id"], size)
    if screen:
        live(project, got["id"])
    else:
        print(f"Started {got['id'] or ''}. See it with: qtdeck work")
    return 0


def fail(msg, code=2):
    print(f"qtdeck work: {msg}", file=sys.stderr)
    return code


def here():
    """The registered project that contains the current folder, or None."""
    cwd, best = Path.cwd().resolve(), None
    for name, ent in dash().read_json(dash().PROJECTS_FILE, {}).items():
        p = Path(os.path.expanduser(str((ent or {}).get("path") or "/nowhere"))).resolve()
        if (p == cwd or p in cwd.parents) and (best is None or len(p.parts) > best[0]):
            best = (len(p.parts), name)
    return best and best[1]


def main(argv):
    if argv[:1] in (["-h"], ["--help"]):
        print(__doc__)
        return 0
    words, project, every, js = [], None, False, False
    it = iter(argv)
    for a in it:
        if a == "--project":
            project = next(it, "")
        elif a == "--all":
            every = True
        elif a == "--json":
            js = True
        elif a.startswith("--"):
            return fail(f"unknown option {one_line(a)}. See: qtdeck work --help")
        else:
            words.append(a)
    if project is not None and project not in dash().read_json(dash().PROJECTS_FILE, {}):
        return fail(f"there is no project called {one_line(project) or '(nothing)'}. See: qtdeck projects")
    project = None if every else project or here()
    screen = sys.stdin.isatty() and sys.stdout.isatty() and not os.environ.get("NO_COLOR")
    if words[:1] == ["show"] and len(words) <= 2:
        got = [r for r in records(None if words[1:] else project) if not words[1:] or words[1] in r["id"]]
        got = [r for r in got if words[1:] and r["id"] == words[1]] or got
        if not got:
            return fail("there is no job " + (f"with {one_line(words[1])} in its id" if words[1:] else "yet"))
        if words[1:] and len(got) > 1:
            return fail(f"{len(got)} jobs have that in their id: " + ", ".join(r["id"] for r in got[:5]))
        print("\n".join(show_text(got[0])))
        return 0
    if words:
        if not project:
            return fail("which project? Run it inside the project's folder, or add --project <name>. See: qtdeck projects")
        return start(project, words, screen)
    if js:
        got = rows(project)
        print(json.dumps({"needs_you": [x for x in got if x["group"] == "needs"], "in_progress": [x for x in got if x["group"] == "progress"]}, indent=2))
    elif screen:
        live(project)
    else:
        _d = dash()
        print("\n".join(list_text(rows(project), spent=_d.spent_today(), budget=_d.daily_budget())))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="replace")
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        print("\nNothing was started.")
        sys.exit(130)
    except (ValueError, RuntimeError, OSError) as e:
        sys.exit(fail(one_line(e), 1))
