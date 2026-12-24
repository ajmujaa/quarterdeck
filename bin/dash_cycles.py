"""The runs of `qtdeck cycle`, as the dashboard reads, starts, answers, stops and continues them.

A part of bin/dashboard.py, in its own file. What belongs to the dashboard is read through dash() when it is needed, so Demo mode and the
tests, which change the dashboard's own names, change them here too."""
import limits as _limits
import subprocess
import time


def dash():
    raise RuntimeError("dash_cycles is a part of the dashboard: import dashboard")


# The records are read only. The one thing the dashboard can do is start a cycle, and only through POST /api/cycle/start
# (start_cycle below), on a project that opted in with "cycle": true. It can also pass on the owner's answer to
# a cycle that asked something (POST /api/cycle/answer), and that cycle then goes on; and
# stop and continue one (POST /api/cycle/stop, /api/cycle/continue), through `qtdeck cycle --stop` and `--resume`. A record that still says
# "running" with no live lock behind it was killed, and is shown as failed, like a fix record in the same position.
def cycle_lock_name(r):
    """The lock `qtdeck cycle` holds while a cycle runs: cycle-<project>-<issue>, or cycle-<project>-t<ticket> for a local ticket (record field "ticket")."""
    key = f"t{r['ticket']}" if isinstance(r.get("ticket"), int) and not isinstance(r.get("ticket"), bool) else r.get("issue")
    return f"cycle-{r.get('project')}-{key}"


def cycle_record(cid, locks):
    if not dash().valid_id(cid):
        return None
    r = dash().read_json(dash().CYCLES / f"{cid}.json", None)
    if not isinstance(r, dict) or r.get("kind") != "cycle":
        return None
    if r.get("status") == "running" and cycle_lock_name(r) not in locks:
        r = {**r, "status": "failed",
             "final": r.get("final") or f"stopped before it finished; resume with: qtdeck cycle --resume {cid}"}
    return r


def cycles_summary(locks, limit=12):
    """The newest cycles, one small row each, for the Mission list. Caulker's own counters live in the same folder and are skipped."""
    out = []
    if dash().CYCLES.is_dir():
        for f in sorted(dash().CYCLES.glob("cyc-*.json"), key=lambda x: x.stat().st_mtime, reverse=True)[:limit]:
            r = cycle_record(f.stem, locks)
            if r:
                out.append({"id": r.get("id"), "project": r.get("project"), "issue": r.get("issue"), "ticket": r.get("ticket"), "branch": r.get("branch"), "title": r.get("title") or "",
                            "status": r.get("status"), "question": r.get("status") == "needs-human" and bool(r.get("question")), "apply": bool(r.get("apply")), "started": r.get("started"),
                            "finished": r.get("finished"), "cost": round(float(r.get("cost") or 0), 4), "pr": r.get("pr")})
    return out


CYCLE_FIXTURE_COST = 7        # the first measured full run (a one-button change) cost about this many dollars; shown only as "about"


CYCLE_AFTER_BUILD = ("assayer", "surveyor", "marshal", "lookout", "pilot", "inspector", "caulker")


def cycle_estimate_calc(totals, ceiling, budget, spent, reserve=3.0):
    """Pure. What a cycle is expected to cost. `totals` are the totals of this project's own finished cycles. With none, there is no
    number to compute, so the answer says so and gives the one measured run as a rough guide; it never invents a range. `reserve`: what the
    dearest step after the build may cost; a step that would not fit is not started, so a cycle can stop that much below the ceiling."""
    out = {"ceiling": ceiling, "stops_from": round(max(0.0, ceiling - reserve), 2), "daily_budget": budget, "spent_today": round(spent, 2),
           "daily_left": None if budget is None else round(max(0.0, budget - spent), 2)}
    t = sorted(float(x) for x in totals if isinstance(x, (int, float)) and x > 0)
    if t:
        n = len(t)
        out.update(basis="own", runs=n, min=round(t[0], 2), median=round(t[n // 2] if n % 2 else (t[n // 2 - 1] + t[n // 2]) / 2, 2), max=round(t[-1], 2))
    else:
        out.update(basis="default", runs=0, typical=CYCLE_FIXTURE_COST,
                   note="no runs of its own yet; the first measured run cost about 7 dollars for a small change")
    return out


def cycle_ceiling():
    try:
        v = float(dash().env_flag("QUARTERDECK_CYCLE_BUDGET", "") or 15)
        return v if v > 0 else 15.0
    except ValueError:
        return 15.0


def cycle_estimate(project, records=None):
    """Reads this project's finished cycles (a full pass: the record reached 'awaiting-review'), the ceiling and today's budget."""
    if records is None:
        records = []
        if dash().CYCLES.is_dir():
            for f in dash().CYCLES.glob("cyc-*.json"):
                r = dash().read_json(f, None)
                if isinstance(r, dict) and r.get("kind") == "cycle":
                    records.append(r)
    mine = [r.get("cost") for r in records if r.get("project") == project and r.get("apply") and r.get("status") == "awaiting-review"]
    try:
        cap = float(dash().env_flag("QUARTERDECK_CALL_BUDGET", "") or 0)
    except ValueError:
        cap = 0.0
    rows, on = _limits.spend_rows(dash().STATE.parent), (dash().read_json(dash().PROJECTS_FILE, {}).get(project) or {}).get("duties") or []
    reserve = max([_limits.estimate(rows, x, cap) for x in CYCLE_AFTER_BUILD if x in on], default=0.0)
    return cycle_estimate_calc(mine, cycle_ceiling(), dash().daily_budget(), dash().spent_today(), reserve)


def start_cycle(project, issue, confirm, ticket=None, size=None):
    """Start `qtdeck cycle <project> --issue <n> --apply`, or `--ticket <n> --apply` for a LOCAL ticket (exactly one of the two), detached, the way a
    duty is started. The record (and so the id) is made by the script a moment after it starts; wait briefly for it. Nothing here merges or
    pushes: that is the script's own rule. A ticket cycle ends at a local branch for the owner to review."""
    dash().no_demo("start a cycle")
    projects = dash().read_json(dash().PROJECTS_FILE, {})
    if not isinstance(project, str) or project not in projects:
        raise ValueError("unknown project")
    if projects[project].get("cycle") is not True:
        raise ValueError(f"'{project}' has not opted in to full cycles: switch it on with: qtdeck enable {project} cycle")
    if ticket is not None and issue is not None:
        raise ValueError("start a cycle from an issue or from a ticket, not both")
    if ticket is not None:
        if type(ticket) is not int or not 0 < ticket < 10**9:
            raise ValueError("bad ticket")
        import tickets as _tk
        try:
            t = _tk.get(project, ticket)
        except _tk.TicketError as e:
            raise ValueError(str(e))
        if t.get("source") == "github":
            raise ValueError(f"ticket {ticket} is GitHub issue #{t.get('issue')}: start the cycle from the issue")
        if t.get("status") not in ("open", "building"):
            raise ValueError(f"ticket {ticket} is {t.get('status')}: a cycle starts from an open ticket")
        key, lock, what = f"t{ticket}", f"cycle-{project}-t{ticket}", f"ticket #{ticket}"
    else:
        if type(issue) is not int or not 0 < issue < 10**7:
            raise ValueError("bad issue")
        key, lock, what = str(issue), f"cycle-{project}-{issue}", f"#{issue}"
    if confirm is not True:
        raise ValueError("a cycle spends money and writes a branch" + ("" if ticket is not None else " and a pull request") + ": confirm it")
    if lock in dash().running_locks():
        raise ValueError(f"a cycle for {what} on {project} is already running")
    b = dash().daily_budget()
    if b is not None and dash().spent_today() >= b:
        raise ValueError(f"today's budget is spent (${dash().spent_today():.2f} of ${b:.2f}); a cycle would stop at once")
    if ticket is not None:
        argv = _tk.argv_cycle(project, ticket, apply=True, size=size)
    else:
        argv = [str(dash().ROOT / "bin" / "qtdeck"), "cycle", project, "--issue", str(issue), "--apply"]
    dash().LOGS.mkdir(exist_ok=True)
    out = open(dash().LOGS / f"cycle-{project}.log", "a")
    out.write(f"\n[{dash().iso(dash().now_utc())}] started by dashboard: {' '.join(argv[2:])}\n")
    out.flush()
    t0 = time.time()
    subprocess.Popen(argv, stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, cwd=str(dash().ROOT), start_new_session=True)
    cid = None
    for _ in range(40):                       # up to 4 s for the script to write its record
        time.sleep(0.1)
        for f in dash().CYCLES.glob(f"cyc-*-{key}-*.json") if dash().CYCLES.is_dir() else []:
            r = dash().read_json(f, None)
            if not isinstance(r, dict) or r.get("project") != project or f.stat().st_mtime < t0 - 1:
                continue
            if (r.get("ticket") == ticket) if ticket is not None else (r.get("issue") == issue and not isinstance(r.get("ticket"), int)):
                cid = r.get("id"); break
        if cid:
            break
    return {"started": f"cycle {project} " + (f"--ticket {ticket}" if ticket is not None else f"--issue {issue}"), "id": cid}


def stop_cycle(cid, confirm):
    """`qtdeck cycle --stop`: ends the cycle and everything it started, books the cost, leaves a record that can go on."""
    dash().no_demo("stop a cycle")
    r = cycle_record(cid, dash().running_locks()) if isinstance(cid, str) else None
    if not r:
        raise ValueError("no such cycle")
    if confirm is not True:
        raise ValueError("stopping ends the work in progress: confirm it")
    if r.get("status") != "running":
        raise ValueError("this cycle is not running")
    p = subprocess.run([str(dash().ROOT / "bin" / "qtdeck"), "cycle", "--stop", cid], capture_output=True, text=True, stdin=subprocess.DEVNULL, cwd=str(dash().ROOT), timeout=60)
    if p.returncode:
        raise RuntimeError((p.stderr.strip().splitlines() or ["it did not stop"])[-1][:300])
    return {"id": cid, "stopped": True}


def continue_cycle(cid, confirm, limit=None):
    """`qtdeck cycle --resume`, detached: the same cycle goes on from the stage that did not finish, with `limit` (dollars) as its new limit if given."""
    dash().no_demo("continue a cycle")
    r = cycle_record(cid, dash().running_locks()) if isinstance(cid, str) else None
    if not r:
        raise ValueError("no such cycle")
    if "continue" not in dash()._work.card(r)["actions"]:
        raise ValueError("this cycle has nothing to continue")
    if limit is not None and (_limits.amount(limit) is None or float(limit) <= float(r.get("cost") or 0)):
        raise ValueError(f"the new limit is an amount in dollars, more than the ${float(r.get('cost') or 0):.2f} it has cost")
    if confirm is not True:
        raise ValueError("the cycle goes on and spends money: confirm it")
    if dash().over_budget():
        raise ValueError("today's budget is spent: the cycle would stop at once")
    dash().LOGS.mkdir(exist_ok=True)
    before = r.get("resumed") or 0
    with open(dash().LOGS / f"cycle-{r['project']}.log", "a") as out:
        out.write(f"\n[{dash().iso(dash().now_utc())}] continued from the dashboard: cycle {cid}\n")
        out.flush()
        subprocess.Popen([str(dash().ROOT / "bin" / "qtdeck"), "cycle", "--resume", cid, *(["--limit", _limits.amount(limit)] if limit is not None else [])], stdout=out, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, cwd=str(dash().ROOT), start_new_session=True)
    for _ in range(40):                       # up to 4 s, so the page does not show it as stopped again
        time.sleep(0.1)
        if ((dash().read_json(dash().CYCLES / f"{cid}.json", {}) or {}).get("resumed") or 0) > before:
            return {"id": cid, "continued": True}
    raise RuntimeError(f"the cycle did not go on; see logs/cycle-{r['project']}.log")


def answer_cycle(cid, answer, confirm):
    """Give the owner's answer to a cycle that asked something; `qtdeck cycle --answer` checks it again, records it and goes on with the same cycle."""
    dash().no_demo("answer a cycle")
    r = cycle_record(cid, dash().running_locks()) if isinstance(cid, str) else None
    if not r:
        raise ValueError("no such cycle")
    if r.get("status") != "needs-human" or not (r.get("question") or {}).get("text"):
        raise ValueError("this cycle is not waiting for an answer")
    if not isinstance(answer, str) or not answer.strip() or len(answer) > 2000 or "\0" in answer:
        raise ValueError("write an answer of 1 to 2000 characters")
    if confirm is not True:
        raise ValueError("the cycle goes on and spends money: confirm it")
    if dash().over_budget():
        raise ValueError("today's budget is spent: the cycle would stop at once")
    dash().LOGS.mkdir(exist_ok=True)
    with open(dash().LOGS / f"cycle-{r['project']}.log", "a") as out:
        out.write(f"\n[{dash().iso(dash().now_utc())}] answered from the dashboard: cycle {cid}\n")      # that it was answered, never the answer
        out.flush()
        subprocess.Popen([str(dash().ROOT / "bin" / "qtdeck"), "cycle", "--answer", cid, answer.strip()], stdout=out, stderr=subprocess.STDOUT,
                         stdin=subprocess.DEVNULL, cwd=str(dash().ROOT), start_new_session=True)
    for _ in range(40):                       # up to 4 s for the script to take the answer, so the page does not show the question again
        time.sleep(0.1)
        if not (dash().read_json(dash().CYCLES / f"{cid}.json", {}) or {}).get("question"):
            return {"id": cid, "answered": True}
    raise RuntimeError(f"the cycle did not take the answer; see logs/cycle-{r['project']}.log")
