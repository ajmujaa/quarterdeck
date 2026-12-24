"""One piece of work, whatever started it (a fix, a cycle, a panel, a brief, a plan), as the Details page shows it. Read only.

A part of bin/dashboard.py, in its own file. What belongs to the dashboard is read through dash() when it is needed, so Demo mode and the
tests, which change the dashboard's own names, change them here too."""
from dash_cycles import cycle_record
import re


def dash():
    raise RuntimeError("dash_missions is a part of the dashboard: import dashboard")


# Composed from state files that already exist (the panel transcript, the fix
# record, the run ledger, the inbox, the fix queue). Nothing is collected for it
# and nothing is written. A mission id names one of four things:
#   fix:<panel>#<item>   a ruling item taken through the fix pipeline
#   panel:<id>           a panel and its ruling
#   run:<at>|<project>|<duty>   one ledger row (a fix run is shown as its fix)
#   attn:<inbox id>      one needs-you entry from a connected source
#   cycle:<id>           one `qtdeck cycle` run, read from its record in state/cycles
NODES = (("brief", "Brief"), ("panel", "Panel"), ("build", "Build"), ("verify", "Verify"), ("review", "Review"))
FIX_STEP_NODE = {"filing": "brief", "planning": "panel", "building": "build", "reviewing": "verify", "verifying": "verify"}
FIX_STEP_TEXT = {
    "filing": "Filing the ruling item as a GitHub issue.",
    "planning": "A developer panel is writing a plan for the change.",
    "building": "The shipwright is building the change in its own worktree.",
    "reviewing": "A second agent is reading the diff.",
    "verifying": "The inspector is checking the change against the issue."}
FIX_FAILED = ("failed", "blocked", "abandoned")


def fix_nodes(r):
    """Pure: the five pipeline nodes of one fix record, or None when the record
    did not come from the fix pipeline (a pull request found on GitHub has no
    steps to show). A node's state is read from what the record holds, never guessed:

      Brief  = the pipeline's "filing" step      done once an issue is filed
      Panel  = "planning"                         done once a plan is recorded
      Build  = "building"                         done once a pull request is recorded
      Verify = "reviewing" + "verifying"          done once the inspector's verdict is recorded
      Review = you                                awaiting while the pull request is open, done when merged

    A running record shows its current step as active and the steps before it
    done. A finished record that stopped early shows the first missing node as
    blocked (failed, blocked, abandoned) or not started (nothing to build,
    taken by someone else). A pull request with no verdict shows Verify as skipped."""
    if not r.get("started"):
        return None
    st = r.get("status")
    out = []
    if st == "running":
        at = [k for k, _ in NODES].index(FIX_STEP_NODE.get(r.get("step"), "brief"))
        states = ["done"] * at + ["active"] + ["notstarted"] * (4 - at)
    else:
        shipped = st in ("pr", "merged", "closed")
        failed = st in FIX_FAILED and not fix_is_nothing(r)
        verdict = r.get("verdict") or ""
        have = {"brief": bool(r.get("issue")) or shipped, "panel": bool(r.get("plan")) or shipped,
                "build": bool(r.get("pr")) or shipped,
                "verify": bool(verdict) and not verdict.startswith("skipped")}
        states, stopped = [], False
        for key in ("brief", "panel", "build", "verify"):
            if stopped:
                states.append("notstarted")
            elif have[key]:
                states.append("done")
            elif key == "verify" and shipped:
                states.append("skipped")
            else:
                states.append("blocked" if failed else "notstarted")
                stopped = True
        states.append("done" if st == "merged" else "awaiting" if st == "pr"
                      else "skipped" if st == "closed" else "notstarted")
    notes = {
        "brief": f"Issue #{r['issue']} filed" if r.get("issue") else "",
        "panel": ("No developer panel needed" if str(r.get("plan") or "").startswith("the ruling item itself")
                  else "Plan written" if r.get("plan") else ""),
        "build": "Pull request opened" if r.get("pr") else "",
        "verify": f"Inspector: {r['verdict']}" if r.get("verdict") else "",
        "review": "Merged" if st == "merged" else "Pull request is open" if st == "pr"
                  else "Closed without merging" if st == "closed" else ""}
    for (key, label), state in zip(NODES, states):
        out.append({"id": key, "label": label, "state": state, "note": notes[key] if state != "notstarted" else ""})
    return out


# A shipwright that answers NO_CHANGE (already fixed on main, or nothing should change) is not a failure. The fix script files it as blocked with
# the answer in the detail, so the mission reads it from there: state "nothing", a calm word, and the reason in plain words.
NOCHANGE_RX = re.compile(r"^\s*NO_CHANGE\b[\s:,-]*", re.I)


def fix_is_nothing(r):
    st = r.get("status")
    return st == "nothing" or (st in FIX_FAILED and NOCHANGE_RX.match(str(r.get("detail") or "")) is not None)


def nothing_view(r):
    """{"reason": plain words, "commit": sha or None} for a fix or cycle that found nothing to build. The reason is the commit when one is named,
    else the answer's one line, clipped; the page escapes it."""
    d = NOCHANGE_RX.sub("", str(r.get("detail") or r.get("final") or ""), count=1)
    d = re.sub(r"\s+\u2014\s+(?:#\d+|item \d+ of \S+|started from the board)\s*$", "", d)
    d = " ".join(d.replace(" \u2014 ", ", ").replace("\u2014", ",").replace("\u2013", "-").split())
    m = re.search(r"\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b", d)
    commit = m.group(0)[:12] if m else None
    reason = f"Already fixed on main in {commit}" if commit else (d[:1].upper() + d[1:] if d else "Nothing needed to change")
    return {"reason": dash()._clip(reason, 160).rstrip(".") + ".", "commit": commit}


def _fix_state(r):
    st = r.get("status")
    return ("running" if st == "running" else "awaiting" if st == "pr" else "nothing" if fix_is_nothing(r)
            else "blocked" if st in FIX_FAILED else "done")


def _fix_detail(r):
    st, d = r.get("status"), r.get("detail") or ""
    if st == "running":
        return "Working", FIX_STEP_TEXT.get(r.get("step"), "The fix is running.")
    if st == "pr":
        return "Waiting for you", "The pull request is open. Review it and merge it yourself; nothing here merges it for you."
    if st == "merged":
        return "Merged", d or "The pull request was merged."
    if fix_is_nothing(r):
        return "Nothing to build", nothing_view(r)["reason"]
    if st in FIX_FAILED:
        return {"blocked": "Not built"}.get(st, (st or "").capitalize()), d or "No reason was recorded."
    return {"nothing": "Nothing to build", "taken": "Taken by someone else", "closed": "Closed"}.get(st, st or "Recorded"), d


def _item_row(n, it, rec, pid):
    if not isinstance(it, dict):
        return None
    return {"n": n, "title": it.get("title"), "severity": it.get("severity"), "tier": it.get("tier"),
            "kind": it.get("kind") or "change", "claim": it.get("claim"), "where": it.get("where"),
            "action": it.get("action"), "support": it.get("support") or [], "overruled": it.get("overruled") or [],
            "note": it.get("note"), "fix": ({"status": rec.get("status"), "pr": rec.get("pr")} if rec else None),
            "mission": f"fix:{pid}#{n}"}


def _disputes(tx, limit=6):
    """Who disputed which item, in the seat's own words. From the transcript's stances."""
    seat_of = {i.get("id"): i for i in tx.get("items") or [] if isinstance(i, dict)}
    out = []
    for s in tx.get("stances") or []:
        if isinstance(s, dict) and s.get("stance") == "dispute" and s.get("by"):
            tgt = seat_of.get(s.get("id")) or {}
            out.append({"by": s.get("by"), "against": tgt.get("seat"), "item": tgt.get("title"), "note": s.get("note") or ""})
    return out[:limit]


def _open_decision(items):
    d = next((i for i in items if i and i["kind"] == "decision"), None)
    return None if not d else {"title": d["title"], "body": d["claim"], "ask": d["action"], "where": d["where"],
                               "options": [], "mission": d["mission"]}


CYCLE_GROUPS = (("brief", "Brief"), ("build", "Build"), ("review", "Review"), ("seal", "Seal"), ("human", "Human review"))
CYCLE_BAD = ("needs-human", "failed", "stopped", "stopped-cap", "stopped-ceiling")


def _cycle_group(sid):
    return ("brief" if sid in ("purser", "panel") else "build" if sid in ("shipwright", "assayer")
            else "human" if sid == "human" else "seal" if sid.startswith("caulk") else "review")


def _money(x):
    return f"${float(x or 0):.2f}"


def cycle_nodes(r):
    """Pure: the five pipeline nodes of one cycle record. A node is read from the stages the record holds in it, never guessed:
    failed stage -> blocked, running -> active, nothing recorded or only 'would' -> not started, all skipped -> skipped, else done.
    A cycle that stopped for a person, a cap or a failure shows the group it stopped in as blocked."""
    stages = [x for x in r.get("stages") or [] if isinstance(x, dict)]
    status = r.get("status")
    out, state_of = [], {}
    for key, label in CYCLE_GROUPS:
        mine = [x for x in stages if _cycle_group(str(x.get("id") or "")) == key]
        real = [x for x in mine if x.get("state") not in ("would", "pending", None)]
        sts = [x.get("state") for x in real]
        if key == "human":
            st = "awaiting" if status == "awaiting-review" else "notstarted"
        elif "failed" in sts:
            st = "blocked"
        elif "running" in sts:
            st = "active"
        elif not real:
            st = "notstarted"
        elif all(v == "skipped" for v in sts):
            st = "skipped"
        else:
            st = "done"
        cost = sum(float(x.get("cost") or 0) for x in mine)
        done = [x for x in real if x.get("state") == "done"]
        note = ""
        if real:
            verdicts = sorted({str(x.get("verdict")) for x in done if x.get("verdict") and x.get("verdict") != "SKIPPED"})
            note = " · ".join(([", ".join(verdicts)] if verdicts else []) + ([_money(cost)] if cost else []))
        if key == "human" and st == "awaiting" and not note:
            note = "Read the local branch" if isinstance(r.get("ticket"), int) else "Read the pull request"
        if st == "skipped":
            note = str(next((x.get("detail") for x in real if x.get("detail")), "") or "").split(":")[0][:60]       # the short reason; the whole one is on the stage's own row
        state_of[key] = st
        out.append({"id": key, "label": label, "state": st, "note": note})
    if status in ("stopped-cap", "stopped-ceiling"):
        for n in out:
            if n["state"] in ("notstarted", "active") and n["id"] != "human":
                n["state"], n["note"] = "blocked", "Not started: stopped at the cap" if status == "stopped-cap" else "Not started: cycle ceiling"
                break
    elif status == "needs-human" and r.get("question"):
        n = next((n for n in reversed(out) if n["state"] == "done"), None)
        if n:
            n["state"], n["note"] = "awaiting", "Has a question"
    elif status in ("needs-human", "failed", "stopped"):
        started = [n for n in out if n["state"] in ("done", "blocked", "active") and n["id"] != "human"]
        if started and not any(n["state"] == "blocked" for n in out):
            started[-1]["state"] = "blocked"
    return out


def cycle_mission(r, out):
    """Fill the mission view of one cycle record `r` into `out`."""
    status = r.get("status") or "running"
    stages = [x for x in r.get("stages") or [] if isinstance(x, dict)]
    cost = float(r.get("cost") or 0)
    what = f"ticket #{r.get('ticket')}" if isinstance(r.get("ticket"), int) else f"#{r.get('issue')}"
    out.update(project=r.get("project"), title=f"Cycle · {what} {r.get('title') or ''}".strip(),
               mission_ref=f"cycle {r.get('id')}", pipeline=cycle_nodes(r), issue=r.get("issue") if isinstance(r.get("issue"), int) else None,
               state={"running": "running", "awaiting-review": "awaiting", "nothing": "nothing"}.get(status, "blocked" if status in CYCLE_BAD else "done"))
    running = next((x for x in stages if x.get("state") == "running"), None)
    local_done = isinstance(r.get("ticket"), int) and not isinstance(r.get("ticket"), bool) and isinstance(r.get("branch"), str) and r.get("branch")
    body = {"running": f"The cycle is working on {running.get('title') if running else 'its next stage'}.",
            "awaiting-review": (f"The crew built it on the local branch {r['branch']}. Nothing was pushed and no pull request exists.{' No test came with it.' if r.get('untested') is True else ''} {dash()._work.doubt(r)}".rstrip() if local_done else (r.get("final") or "")) + f" It cost {_money(cost)} in all.",
            "nothing": r.get("final") or "There was nothing to build.",
            "report-only": r.get("final") or "A report-only cycle: nothing was written."}.get(status, r.get("final") or "No reason was recorded.")
    card = dash()._work.card({**r, "status": status})
    title = card["title"]
    q = r.get("question") if status == "needs-human" and isinstance(r.get("question"), dict) else None
    if q:
        out["question"] = {"stage": str(q.get("stage") or ""), "text": str(q.get("text") or "")[:2000]}
        out["state"] = "awaiting"
        body = out["question"]["text"]
    elif status in CYCLE_BAD:
        if status != "stopped":             # the owner knows why
            out["blocker"] = {"cause": body, "cls": None, "rerun": False}
        body = "The stages that finished are on the record and are not repeated when it goes on."
    out["cycle_can"] = next((a for a in card["actions"] if a != "answer"), "")
    out["detail"] = {"title": title, "body": body}
    if isinstance(r.get("ticket"), int) and not isinstance(r.get("ticket"), bool):
        # a ticket cycle ends at a local branch: what the owner needs to review it, and one line of what is next (plain text; the page selects, never links, the command)
        branch = r.get("branch") if isinstance(r.get("branch"), str) else None
        review = str(r.get("review") or "")[:500]
        nxt = {"running": "The crew is working. Nothing is pushed and no pull request is made for a local ticket.",
               "awaiting-review": f"Review the branch {branch or ''}, merge it yourself if you agree, or connect a GitHub repo to run the reviewers on a pull request.".replace("  ", " "),
               "needs-human": "Answer the question and the same work goes on." if q else "A person has to look at this. The reason is above; the ticket stays on the list.",
               "failed": "Continue the cycle; what is finished is not repeated."}.get(status, "")
        out["ticket"] = {"n": r["ticket"], "branch": branch, "review": review, "next": nxt}
    # the history lens is the stage table: one row per stage, its cost in the detail
    out["history"] = [{"at": x.get("finished") or x.get("started"), "duty": x.get("title") or x.get("id"), "verdict": x.get("verdict") or x.get("state"),
                       "detail": " · ".join(t for t in (_money(x.get("cost")) if x.get("cost") else "", str(x.get("detail") or "")[:300]) if t)}
                      for x in stages]
    done = [x for x in stages if x.get("state") == "done"]
    proof = f"{len(done)} stage(s) finished for {_money(cost)} in total" + (f" over {r.get('seconds')}s" if r.get("seconds") else "") + "."
    if r.get("pr") or stages:
        out["evidence"] = {"pr": r.get("pr"), "verdict": None, "plan": None, "tier": None, "diff": None, "proof": proof}


def brief_mission(r, out):
    """Fill the mission view of one design brief (brief_public form) into `out`. What the owner can answer is decided by the page from
    the record's status; this only says where the brief stands, in plain words."""
    st, m = r.get("status"), r.get("mockups") or {"state": "none"}
    ms = m.get("state", "none")
    title = (r.get("brief") or {}).get("title") or (r.get("idea") or "")[:60] or "A new idea"
    state = ("running" if st == "drafting" or ms == "working" else "blocked" if st == "failed" or ms == "failed"
             else "awaiting" if st in ("proposed", "changes_requested") or ms == "ready" else "done")
    words = {
        "drafting": ("Writing the brief", "Quarterdeck is writing the brief. It takes a minute or two and appears here when it is ready."),
        "failed": ("The brief did not get written", r.get("error") or dash().plain_failure("")),
        "proposed": ("Waiting for you", "Read the brief below. Approve it, or ask for changes. Nothing is drawn or built until you approve."),
        "changes_requested": ("You asked for changes", "Your notes are kept. Write the next version and it will take them into account."),
        "superseded": ("Replaced by a newer version", "A newer version of this brief was written from your notes."),
        "approved": ("Approved", "The brief is approved. Next, you can have a mock-up made of each screen: a picture to look at, not a working page."),
    }[st if st in ("drafting", "failed", "proposed", "changes_requested", "superseded", "approved") else "failed"]
    if st == "approved" and ms == "working":
        words = ("Making the mock-ups", "Quarterdeck is drawing one page for each screen. They appear here when they are ready.")
    elif st == "approved" and ms == "failed":
        words = ("The mock-ups did not get made", m.get("error") or dash().plain_failure(""))
    elif st == "approved" and ms == "ready":
        words = ("Mock-ups ready to look at", "Look at each screen below, then approve the set or ask for changes.")
    elif st == "approved" and ms == "approved":
        words = ("Brief and mock-ups approved", "You are done here. Nothing has been built and nothing in your project has changed. The brief and the pictures stay on this page for whoever builds it.")
    elif st == "approved" and ms == "changes_requested":
        words = ("You asked for changes to the mock-ups", "Your notes are kept. Make the mock-ups again and they will take them into account.")
    node = lambda i, lab, s, note="": {"id": i, "label": lab, "state": s, "note": note}
    out.update(project=r.get("project") or None, title=f"Brief · {title}", mission_ref="design brief", state=state,
               pipeline=[node("brief", "Brief", "active" if st == "drafting" else "blocked" if st == "failed" else "done"),
                         node("approved", "Approved", "done" if st in ("approved",) else "blocked" if st == "changes_requested" else "awaiting" if st == "proposed" else "notstarted"),
                         node("mockups", "Mock-ups", "active" if ms == "working" else "blocked" if ms == "failed" else "done" if ms in ("ready", "approved", "changes_requested") else "notstarted",
                              f"{len(m.get('pages') or [])} screens" if m.get("pages") else ""),
                         node("mockups-ok", "Mock-ups approved", "done" if ms == "approved" else "awaiting" if ms == "ready" else "blocked" if ms == "changes_requested" else "notstarted")]
               if st != "superseded" else None,
               detail={"title": words[0], "body": words[1]}, brief=r)
    if state == "blocked":
        out["blocker"] = {"cause": words[1], "cls": None, "rerun": False}
    if r.get("issue"):
        out["issue"] = r["issue"]


def plan_mission(p, out):
    """Fill the mission view of one sprint plan (the record plan.py wrote) into `out`."""
    st, moved = p.get("status"), [x for x in p.get("moves") or [] if x.get("result") == "moved"]
    n = len(p.get("sprint") or [])
    state = "done" if st == "superseded" or (st == "approved" and moved and len(moved) >= n) else "awaiting"
    words = {"proposed": ("Waiting for you", "Read the plan below. Approve it if the order and the sizes look right. No card moves when you approve."),
             "approved": ("Approved", "No card has moved yet. Move the cards when you are ready: you will see each move first."),
             "superseded": ("Replaced by a newer plan", "A newer plan was written for this project.")}.get(st, ("Recorded", ""))
    if st == "approved" and moved:
        words = (f"{len(moved)} of {n} cards moved", "The cards that could move have moved. The ones left alone, and why, are listed below.")
    node = lambda i, lab, s: {"id": i, "label": lab, "state": s, "note": ""}
    # the cost line is the planner's own sentence: priced by the harness from measured runs, "unknown" when there are none, never invented
    t, runs = p.get("total_cost"), int(p.get("measured_runs") or 0)
    out["cost_line"] = "Expected cost of the sprint: " + ((f"about ${t['low']:.2f}" if abs(t["high"] - t["low"]) < 0.005 else f"${t['low']:.2f} to ${t['high']:.2f}") if t else "unknown (no measurement yet)")
    out["cost_basis"] = (f"Priced from {runs} finished run(s) of this project (cycle records and fix runs). A size is matched to runs only where an approved plan sized that issue; otherwise the range pools all runs and says so."
                         if runs else "No run of this project is measured yet, so every cost is unknown. The only measured reference is from a different project: the first full cycle on a fixture cost about 7.4 dollars for a one-button change. That is a reference from a different project, not an estimate for this one.")
    out.update(project=p.get("project"), title=f"Sprint plan · {p.get('project')} · {(p.get('created') or '')[:10]}", mission_ref="sprint plan", state=state,
               pipeline=[node("plan", "Plan", "done"), node("ok", "Approved", "done" if st == "approved" else "awaiting" if st == "proposed" else "notstarted"),
                         node("moved", "Cards moved", "done" if moved else "notstarted")] if st != "superseded" else None,
               detail={"title": words[0], "body": words[1]}, plan=p)


def compose_mission(mid, get_panel, fixes, runs, inbox, queue, get_cycle=None, get_brief=None, get_plan=None):
    """Pure. get_panel(id) -> transcript or None; fixes = fix_index(); runs = ledger rows,
    newest first; inbox = inbox_items(); queue = queue_view(); get_cycle(id) -> a cycle record or None.
    None when the id names nothing."""
    if not isinstance(mid, str) or len(mid) > 300 or ":" not in mid:
        return None
    kind, ref = mid.split(":", 1)
    hint = None          # the record's own status where it explains a finished mission (nothing to build, taken, report-only)
    out = {"id": mid, "kind": kind, "project": None, "title": "", "state": "idle", "pipeline": None,
           "detail": {"title": "", "body": ""}, "blocker": None, "decision": None, "evidence": None,
           "items": [], "disputes": [], "history": [], "mission_ref": ""}
    if kind in ("fix", "panel"):
        pid, _, n = ref.partition("#")
        if not dash().valid_id(pid) or (kind == "fix" and not n.isdigit()):
            return None
        tx = get_panel(pid) if pid != "issue" else None
        rec = fixes.get(f"{pid}#{n}") if kind == "fix" else None
        if tx is None and rec is None:
            return None
        tx = tx or {}
        project = tx.get("project") or (rec or {}).get("project")
        ruling = tx.get("ruling") or []
        items = [x for x in (_item_row(i + 1, it, fixes.get(f"{pid}#{i + 1}"), pid) for i, it in enumerate(ruling)) if x]
        out.update(project=project, items=items, disputes=_disputes(tx))
        if kind == "panel":
            st = tx.get("status")
            out.update(title=tx.get("headline") or tx.get("subject") or f"{tx.get('discipline')} panel",
                       mission_ref=f"{tx.get('discipline') or 'panel'} panel")
            panel = "active" if st == "running" else "blocked" if st == "abandoned" else "done"
            per = [fix_nodes(fixes[f"{pid}#{i['n']}"]) for i in items if i["kind"] == "change" and f"{pid}#{i['n']}" in fixes]
            per = [p for p in per if p]

            def agg(idx):
                col = [p[idx]["state"] for p in per]
                for s in ("blocked", "awaiting", "active"):
                    if s in col:
                        return s
                if col and all(s == "done" for s in col):
                    return "done"
                return "active" if "done" in col else "notstarted"          # some items further along than others: the step is under way
            seats = len(tx.get("seats") or [])
            ref = out.get("mission_ref") or "panel"
            # Build, Verify and Review belong to a fix, not to a panel: a panel mission needs only Brief and Panel. They are shown from the fixes started
            # from its items; with none started they are not needed, and nothing here is "Not started" under a Done badge.
            tail = ([{"id": NODES[k][0], "label": NODES[k][1], "state": agg(k), "note": "per item"} for k in (2, 3, 4)] if per
                    else [{"id": NODES[k][0], "label": NODES[k][1], "state": "skipped", "note": f"Not needed for a {ref} mission"} for k in (2, 3, 4)])
            out["fixes_started"] = len(per)
            out["pipeline"] = ([{"id": "brief", "label": "Brief", "state": "done", "note": ""},
                                {"id": "panel", "label": "Panel", "state": panel, "note": f"{seats} seats" if seats else ""}] + tail)
            decision = _open_decision(items) if st == "done" else None
            out["decision"] = decision
            out["state"] = "running" if st == "running" else "blocked" if st == "abandoned" else "awaiting" if decision else "done"
            body = {"running": "The seats are still arguing. The ruling appears here when the chair has made it.",
                    "abandoned": "The panel stopped before it reached a ruling."}.get(st) \
                or f"The chair ruled on {len(items)} {'item' if len(items) == 1 else 'items'}. Each one is listed in the Work tab."
            out["detail"] = {"title": {"running": "Panel in progress", "abandoned": "Panel stopped"}.get(st, "Ruled"), "body": body}
            if st == "abandoned":
                out["blocker"] = {"cause": body, "cls": None, "rerun": False}
        else:
            item = next((i for i in items if i["n"] == int(n)), None)
            queued = any(q.get("panel") == pid and str(q.get("item")) == n for q in (queue.get(project) or {}).get("items", []))
            out.update(title=(rec or {}).get("title") or (item or {}).get("title") or f"Item {n}",
                       mission_ref=f"issue #{rec['issue']}" if (rec or {}).get("issue") else f"item {n}",
                       items=[item] if item else [], decision=_open_decision([item]) if item else None)
            if rec:
                hint = "nothing" if fix_is_nothing(rec) else rec.get("status")
                if isinstance(rec.get("issue"), int):
                    out["issue"] = rec["issue"]                 # the page offers "Make a brief for this issue"
                if hint == "nothing":
                    out["nothing"] = nothing_view(rec)
                    out["issue_closed"] = rec.get("issue_closed")
                if rec.get("status") == "merged":
                    out["merged"] = {"at": rec.get("merged"), "commit": rec.get("merge_commit"), "by": rec.get("source")}
                if rec.get("pr"):
                    seen = dash()._pr_checked.get(rec["pr"])           # what GitHub last said about it, when this process asked
                    out["github"] = {"state": seen[1]["state"] if seen and seen[1] else None}
                out["fix_status"] = rec.get("status")
                out["pipeline"] = fix_nodes(rec)
                out["state"] = _fix_state(rec)
                t, b = _fix_detail(rec)
                out["detail"] = {"title": t, "body": b}
                if rec.get("status") in FIX_FAILED and hint != "nothing":
                    out["blocker"] = {"cause": b, "cls": None, "rerun": item is not None}
                v = rec.get("verdict") or ""
                diff = rec.get("diff") if isinstance(rec.get("diff"), str) else ""
                if rec.get("pr") or v or diff:
                    out["evidence"] = {"pr": rec.get("pr"), "verdict": v or None, "plan": rec.get("plan"), "tier": rec.get("tier"),
                                       "diff": diff[:6000] or None,
                                       "proof": (f"The inspector recorded {v}. The record does not say which commit it checked, so a later commit is not covered."
                                                 if v and not v.startswith("skipped") else (v or None))}
                if rec.get("fixrun"):
                    out["history"] = [{"at": r.get("at"), "duty": r.get("duty"), "verdict": r.get("verdict"), "detail": r.get("detail")}
                                      for r in runs if r.get("fixrun") == rec["fixrun"]][:20]
            else:
                out["pipeline"] = [{"id": k, "label": lab, "state": "done" if k == "brief" else "notstarted", "note": ""} for k, lab in NODES]
                out["detail"] = ({"title": "Waiting in the fix queue", "body": "It starts when the item ahead of it finishes."} if queued
                                 else {"title": "Not started", "body": "The panel ruled this worth doing. Nothing has been started on it."})
                if out["decision"]:
                    out["state"] = "awaiting"
    elif kind == "run":
        at, _, rest = ref.partition("|")
        project, _, duty = rest.partition("|")
        r = next((x for x in runs if x.get("at") == at and x.get("project") == project and x.get("duty") == duty), None)
        if r is None:
            return None
        hit = next((f for f in fixes.values() if r.get("fixrun") and f.get("fixrun") == r["fixrun"]), None)
        if hit:
            return compose_mission(f"fix:{hit['panel']}#{hit['item']}", get_panel, fixes, runs, inbox, queue)
        bad = (r.get("verdict") or "") in dash().BAD_VERDICTS
        out.update(project=project, title=f"{duty}: {r.get('detail') or r.get('verdict') or 'run'}", mission_ref=f"{duty} run",
                   state="blocked" if bad else "nothing" if (r.get("verdict") or "") == "NO_CHANGE" else "done",
                   detail={"title": "Nothing to build" if (r.get("verdict") or "") == "NO_CHANGE" else r.get("verdict") or "Recorded", "body": r.get("detail") or "No detail was recorded."},
                   history=[{"at": x.get("at"), "duty": x.get("duty"), "verdict": x.get("verdict"), "detail": x.get("detail")}
                            for x in runs if x.get("project") == project and x.get("duty") == duty][:20])
        if bad:
            out["blocker"] = {"cause": r.get("detail") or r.get("verdict"), "cls": None, "rerun": False}
        if r.get("url"):
            out["evidence"] = {"pr": r["url"], "verdict": r.get("verdict"), "plan": None, "tier": None, "diff": None, "proof": None}
    elif kind == "cycle":
        r = get_cycle(ref) if get_cycle and dash().valid_id(ref) else None
        if not r:
            return None
        cycle_mission(r, out)
        hint = r.get("status")
    elif kind == "brief":
        r = get_brief(ref) if get_brief and isinstance(ref, str) and len(ref) <= 40 else None
        if not r:
            return None
        brief_mission(r, out)
    elif kind == "plan":
        p = get_plan(ref) if get_plan and dash().valid_id(ref) else None
        if not p:
            return None
        plan_mission(p, out)
    elif kind == "attn":
        a = next((x for x in inbox if x.get("id") == ref), None)
        if a is None:
            return None
        src = str(a.get("addon") or a.get("place") or (a.get("source") if a.get("source") not in (None, "", "local") else "") or "")
        if src:
            out["addon"] = src[:60]          # an alert from an add-on: the page names the add-on where it would otherwise say "No project"
        out.update(project=a.get("project"), title=a.get("label") or f"{a.get('project') or 'Local'} {a.get('duty') or ''}".strip(),
                   mission_ref=a.get("source") or "attention", state="blocked",
                   detail={"title": "Needs a look", "body": a.get("text") or ""},
                   blocker={"cause": a.get("text") or "", "cls": a.get("blocker"), "rerun": False, "place": a.get("place")})
    else:
        return None
    out["line"] = mission_line(out, hint)
    _settle_steps(out, hint)
    return out


# The steps a finished mission does not show as "Not started": a step the kind never needed (or that did not apply) is "Skipped", with the reason in its note.
# A mission still under way keeps its pending steps as "Not started": those are still to come.
def _settle_steps(out, hint=None):
    nodes = out.get("pipeline")
    if not nodes or out.get("state") not in ("done", "nothing"):
        return
    kind, ref = out.get("kind"), out.get("mission_ref") or ""
    why = {"brief": "Optional, not made", "cycle": "Not needed for a cycle mission"}.get(kind) or f"Not needed for a {kind if kind != 'panel' else (ref or 'panel')} mission"
    if hint in ("nothing", "report-only", "taken"):
        why = {"nothing": "Not needed: nothing to build", "report-only": "Not needed: a report-only cycle", "taken": "Not needed: taken by someone else"}[hint]
    for n in nodes:
        if n.get("state") == "notstarted":
            n["state"], n["note"] = "skipped", why


def mission_line(out, hint=None):
    """One plain sentence under a mission's title: what its state means and what comes next, built from the mission's own data. Empty
    when the state speaks for itself (a mission still running, blocked or waiting says so in its own card)."""
    kind, state, project = out.get("kind"), out.get("state"), out.get("project")
    body = (out.get("detail") or {}).get("body") or ""
    if kind == "cycle" and state == "awaiting":
        return (out.get("ticket") or {}).get("next") or body
    if state not in ("done", "nothing"):
        return ""
    if kind == "panel":
        n, k = len(out.get("items") or []), out.get("fixes_started") or 0
        if not n:
            return "The panel ruled nothing worth doing, so there is nothing to fix."
        if k:
            return f"The panel ruled on {n} {'item' if n == 1 else 'items'}; fixing them is optional and {k} {'fix has' if k == 1 else 'fixes have'} been started. Each fix is a mission of its own."
        return (f"The panel ruled on {n} {'item' if n == 1 else 'items'}; fixing them is optional, start it from the Work tab."
                + (f" They would be fixed in {project}." if project else ""))
    if kind == "fix":
        return {"merged": "The pull request was merged. Nothing more is needed.", "closed": "The pull request was closed without merging.",
                "nothing": "There was nothing to build, so nothing more happens.", "taken": "Someone else already took this one."}.get(hint or "", body)
    if kind == "cycle":
        return {"nothing": "The cycle found nothing to build, so nothing is waiting.", "report-only": "A report-only cycle: nothing was written and nothing is waiting."}.get(hint or "", body)
    if kind == "run":
        if (out.get("detail") or {}).get("title") == "SUGGESTED":
            where = project or "the project"
            cmd = "qtdeck run " + (project or "<project>") + ' logkeeper --pick N --why "your reason" --apply'
            return (f"This run only listed the decisions the code implies. It wrote nothing to {where}, and nothing is waiting for you. "
                    f"To record one, run: {cmd} (N is its number in the list). It opens a pull request. "
                    "Records made from earlier lists are in History.")
        return "The run finished and its result is on this page. Nothing is waiting for you."
    return body


def mission_view(mid):
    rows = [r for r in dash().read_json(dash().STATE / "runs.json", []) if isinstance(r, dict)]
    last = {(r.get("project"), r.get("duty")): r for r in rows}
    return compose_mission(
        mid, lambda pid: dash().read_json(dash().PANELS / f"{pid}.json", None), dash().fix_index(dash().running_locks()),
        [dash()._split_verdict(r) for r in rows[-400:][::-1]], dash().inbox_items(last), dash().queue_view(),
        get_cycle=lambda cid: cycle_record(cid, dash().running_locks()),
        get_brief=lambda bid: dash()._safe(lambda: dash().brief_public(dash().brief_load(bid))), get_plan=lambda pid: dash()._safe(lambda: dash().plan_load(pid)))
