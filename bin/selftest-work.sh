#!/bin/bash
# `qtdeck work`: the whole way from a sentence to a decision in a terminal, with no browser and no dashboard running. Everything runs in a throwaway
# Quarterdeck against the fake provider and a real throwaway git repository; the live view runs in a real pseudo-terminal of 80 by 24.
#
#   1  the words and buttons for every state (bin/work.py card), the one table the terminal and the dashboard share
#   2  text from a model or an issue cannot steer the terminal; every screen fits 80 columns
#   3  one ticket from request to Decide: draft, confirm, a question answered, stop, continue, show
#   4  a job that reached its limit goes on with a higher one, for that job only
#   5  plain text when the output is no terminal or NO_COLOR is set; --json; the project of the current folder
ST_PROVIDER=fake
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
st_skip_if_nested_sandbox selftest-work
st_init planner purser panel shipwright surveyor inspector
cp -R "$REAL"/bin/. "$T/bin/"; rm -rf "$T/bin/__pycache__" "$T/bin/integrations/__pycache__"
cp -R "$REAL/packs" "$T/packs"; mkdir -p "$T/home" && export HOME="$T/home" XDG_CONFIG_HOME="$T/home/.config"
export QUARTERDECK_HOME="$T" REAL T; touch "$T/.quarterdeck-home"
st_registry '["planner","purser","panel","shipwright"]' '{"cycle":true}'
st_repo; git -C "$T/work" checkout -q main; printf 'def counter_reset(n):\n    return n\n' > "$T/work/app.py"; git -C "$T/work" add -A; git -C "$T/work" commit -q -m app; git -C "$T/work" push -q origin main
mkdir -p "$T/other/sub"; git init -q -b main "$T/other"; printf 'x\n' > "$T/other/a"; git -C "$T/other" add -A; git -C "$T/other" commit -q -m init
jq --arg o "$T/other" '. + {other: (.tp + {path:$o, repo:"", cycle:false})}' "$T/config/projects.json" > "$T/p.json" && mv "$T/p.json" "$T/config/projects.json"
export QUARTERDECK_FAKE_SCRIPT="$T/fake-script.json" QUARTERDECK_DAILY_BUDGET=100 QUARTERDECK_CALL_BUDGET=1 QUARTERDECK_CYCLE_BUDGET=15
printf '%s\n' '#!/bin/bash' 'case "$1" in *"Build this one ticket"*) sed "s/return n/return 0/" app.py > app.py.t && mv app.py.t app.py ;; esac' > "$T/claude-hook"; chmod +x "$T/claude-hook"

cat > "$T/t.py" <<'PY'
import fcntl, json, os, pty, re, select, signal, struct, subprocess, sys, termios, time
T = os.environ["T"]; sys.path.insert(0, T + "/bin")
import tickets as K, work as W
fails = 0
def chk(label, cond, seen=""):
    global fails
    print(("  ok    " if cond else "  FAIL  ") + label + ("" if cond else "  | " + str(seen)[-900:])); fails += not cond; sys.stdout.flush()
ESC = "\x1b"
# ---- 1
def rec(status, **k): return {"kind": "cycle", "id": "cyc-tp-t1-1", "project": "tp", "ticket": 1, "title": "Add a reset button", "status": status, "apply": True, "cost": 4.5, "stages": [], "budget": {"ceiling": 15}, "final": "why it ended", **k}
run = lambda duty: W.card(rec("running", stages=[{"id": duty, "duty": duty, "title": duty.title(), "state": "running"}]))
c = {s: W.card(rec(s)) for s in ("awaiting-review", "stopped-ceiling", "stopped-cap", "stopped", "failed", "nothing", "needs-human")}
chk("a running job says which of the three steps it is in, and can be stopped", [run(d)["title"] for d in ("purser", "panel", "shipwright", "surveyor", "caulker")] == ["Planning", "Planning", "Building", "Reviewing", "Reviewing"] and run("panel")["actions"] == ["stop"] and run("panel")["group"] == "progress")
q = W.card(rec("needs-human", question={"stage": "purser", "text": "Ask first?"}))
chk("a question is shown as itself, with Answer", (q["group"], q["body"], q["actions"]) == ("needs", "Ask first?", ["answer"]))
chk("open findings are counted; ready, limit, stopped and failed each say so, and only what can go on offers it",
    W.card(rec("needs-human", final="3 finding(s) are still open after 1 fix round"))["title"] == "3 findings still open" and c["awaiting-review"]["title"] == "Ready for you" and c["stopped-ceiling"]["title"] == "Reached your limit at $4.50"
    and c["stopped"]["title"] == "You stopped it" and W.card(rec("failed", final="why it ended. Resume with: qtdeck cycle --resume x"))["body"] == "why it ended." and [k for k, v in c.items() if "continue" in v["actions"]] == ["stopped-ceiling", "stopped-cap", "stopped", "failed"], c)
chk("  and the line under it adds something: what the limit stopped, what the surveyor found",
    W.card(rec("stopped-ceiling", final="stopped at the cycle ceiling: this cycle has cost $4.50 of its $5. To go on, give"))["body"] == "This cycle has cost $4.50 of its $5."
    and [W.card(rec("awaiting-review", branch="b", **f))["body"].split("It is on")[0] for f in ({}, {"findings": [], "untested": False}, {"findings": [1, 2], "untested": True})] == ["", "The surveyor found nothing wrong. ", "The surveyor has 2 findings. No test came with it. "])
st = lambda v, d: {"stages": [{"duty": "inspector", "verdict": v, "detail": d}]}
chk("the list has one short line for a job, and a doubt is always in it", [W.short(rec("awaiting-review", branch="b", **f)) for f in ({"findings": []}, {"findings": [1], "pr": "https://github.com/a/b/pull/78", **st("UNPROVEN", "@3cbe3488 — why")}, {"untested": True, **st("BROKEN", "x")})]
    == ["No findings", "Pull request #78 · 1 finding · Not proven", "The inspector says it is broken · No test"] and W.short(rec("stopped-cap", final="stopped at the cap: x")) == "" and W.short(rec("failed", final="why it ended.")) == "why it ended.")
chk("  an inspector that is not convinced is on the card, one that is adds nothing", [W.card(rec("awaiting-review", branch="b", **st(v, "@3cbe3488 — — an empty list crashes it.")))["body"].split("It is on")[0] for v in ("UNPROVEN", "BROKEN", "PROVEN")]
    == ["The inspector is not convinced: an empty list crashes it. ", "The inspector says it is broken: an empty list crashes it. ", ""])
chk("nothing to change is finished, not something that needs you", c["nothing"]["group"] == "done" and all(c[k]["group"] == "needs" for k in c if k != "nothing"))
chk("r remove branch is in the key line for awaiting-review with branch, not for other states or no branch",
    "remove" in W.row(rec("awaiting-review", branch="b"))["actions"]
    and "remove" not in W.row(rec("awaiting-review"))["actions"]
    and "remove" not in W.row(rec("needs-human", question={"stage": "p", "text": "q"}))["actions"]
    and "remove" not in W.row(rec("running", stages=[{"id": "s", "duty": "shipwright", "title": "S", "state": "running"}]))["actions"]
    and "remove" not in W.row(rec("nothing"))["actions"]
    and "remove" not in W.row(rec("report-only"))["actions"])
# ---- 2
bad = ESC + "[31mred" + ESC + "]0;title\x07 \x9b2Jx \u202eevil\u200b\x08\ttab\r\nnext"
chk("control, escape and direction characters never reach the terminal; the words and line ends do", W.plain(bad) == "red x evil tab\nnext", repr(W.plain(bad)))
rows = [{**rec("needs-human", title=bad * 9, question={"stage": "purser", "text": bad * 40}), "id": "cyc-%d" % i} for i in range(30)]
rows = [W.row(r) for r in rows]
fr = [W.frame(rows, 80, 24, sel) for sel in (0, 15, 29)] + [W.frame(rows, 40, 10, 5), W.frame([], 80, 24, 0)]
chk("every screen fits its size, at 80 by 24 and smaller, and the chosen row is on it", all(len(f) <= h and all(len(t) < w and t.isprintable() for t, _ in f) for f, w, h in zip(fr, (80, 80, 80, 40, 80), (24, 24, 24, 10, 24)))
    and all(any(st == "sel" for _, st in f) for f in fr[:4]), fr)
# ---- 3
def script(*r): open(T + "/fake-script.json", "w").write(json.dumps(list(r)))
def recs(): return [json.load(open(T + "/state/cycles/" + f)) for f in sorted(os.listdir(T + "/state/cycles")) if f.startswith("cyc-") and f.endswith(".json")] if os.path.isdir(T + "/state/cycles") else []
def until(ok, s=120):
    end = time.time() + s
    while time.time() < end:
        try:
            v = ok()
            if v: return v
        except ValueError: pass
        time.sleep(0.2)
class Term:
    """`qtdeck work ...` in a pseudo-terminal of 80 by 24."""
    def __init__(self, *args, cwd=T + "/work", **env):
        self.buf, self.pid_fd = "", None
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 24, 80, 0, 0)); os.chdir(cwd)
            os.environ.update(TERM="xterm", LANG="C.UTF-8", **env); os.environ.pop("COLUMNS", None); os.environ.pop("LINES", None)
            if "NO_COLOR" not in env: os.environ.pop("NO_COLOR", None)
            os.execvp("bash", ["bash", T + "/bin/qtdeck", "work", *args])
    def pump(self, s=0.2):
        end = time.time() + s
        while time.time() < end:
            if select.select([self.fd], [], [], 0.05)[0]:
                try: self.buf += os.read(self.fd, 65536).decode("utf-8", "replace")
                except OSError: return
    def see(self, words, s=60):
        end = time.time() + s
        while time.time() < end:
            self.pump()
            text = " ".join(re.sub(r"\x1b(\[[0-9;?]*[ -/]*[@-~]|[()][A-Z0-9]|[=>78])", " ", self.buf).split())
            if words in text: return True
        return False
    def key(self, k): self.buf = ""; os.write(self.fd, k.encode())
    def end(self):
        for _ in range(100):
            self.pump(0.05); p, st = os.waitpid(self.pid, os.WNOHANG)
            if p: return os.waitstatus_to_exitcode(st)
        os.kill(self.pid, signal.SIGKILL); os.waitpid(self.pid, 0); return None
DRAFT = {"match": "TICKETS_JSON", "text": 'TICKETS_JSON: ' + json.dumps({"tickets": [{"title": "Add a reset button", "body": "Sets the count to zero.", "acceptance": ["Press Reset: the count shows 0"]}]}) + "\nRESULT: DRAFTED 1 tickets", "cost_usd": 0.05}
RULING = {"match": "RULING_JSON", "text": 'HEADLINE: one change\nRULING_JSON: [{"kind":"change","tier":"routine","area":"app","severity":"major","title":"Make counter_reset return zero","claim":"it returns its argument","where":"app.py","why":"the ticket asks for zero","action":"return 0","support":["shipwright"],"overruled":[],"note":""}]\nRESULT: RULED 1', "cost_usd": 0.05}
ITEMS = {"text": 'ITEMS_JSON: [{"area":"app","severity":"major","title":"Make counter_reset return zero","claim":"it returns its argument","where":"app.py","why":"the ticket asks for zero","action":"return 0"}]\nRESULT: ITEMS 1', "cost_usd": 0.05}
BUILD = {"match": "Build this one ticket", "text": "RESULT: FIXED the counter resets to zero", "cost_usd": 0.05}
READY = {"match": "REQUIREMENTS_JSON", "text": 'REQUIREMENTS_JSON: {"summary":"Let the counter be reset","requirements":[{"what":"Reset sets the counter to zero","accept":"Call counter_reset(5) and check the result equals 0"}],"out_of_scope":["styling"]}\nRESULT: READY 1 requirement(s)', "cost_usd": 0.05}
ASK = {"match": "REQUIREMENTS_JSON", "text": "RESULT: NEEDS_HUMAN should Reset ask first?", "cost_usd": 0.05}
SLOW = {**READY, "sleep": 60}
script(DRAFT, ASK)
open(T + "/editor", "w").write("#!/bin/sh\nif [ -e '" + T + "/empty' ]; then : > \"$1\"; else echo 'Press it twice: still 0' >> \"$1\"; fi\n"); os.chmod(T + "/editor", 0o755)
t = Term("add", "a", "reset", "button", PAGER="less -S", VISUAL=T + "/editor")
chk("a sentence becomes a draft, shown with its checks, the size, the limit and that nothing is pushed", t.see("Start?") and all(t.see(w, 1) for w in ("Add a reset button", "Press Reset: the count shows 0", "Quick", "$15.00", "Nothing is pushed")) and not recs(), t.buf)
t.key("e\n"); chk("  e opens the checks in your editor, and the card comes back with what you wrote", t.see("Press it twice: still 0") and t.see("Start?"), t.buf)
open(T + "/empty", "w").close(); t.key("e\n"); chk("  an empty file changes nothing", t.see("checks are unchanged") and t.see("Start?") and "Press it twice: still 0" in t.buf, t.buf)
t.key("s\n"); chk("  the size can be changed before it starts", t.see("Standard") and t.see("Start?") and not recs(), t.buf)
t.key("y\n"); chk("  yes starts it and opens the live view; its question arrives there by itself", t.see("Needs you") and t.see("should Reset ask first?"), t.buf)
r = recs()[0]; cid = r["id"]
chk("  it is a local ticket, of the size that was chosen", r["ticket"] == 1 and r["size"] == "standard" and K.get("tp", 1)["title"] == "Add a reset button" and K.get("tp", 1)["acceptance"] == ["Press Reset: the count shows 0", "Press it twice: still 0"])
script(SLOW, RULING, BUILD, ITEMS)
t.key("a"); ok = t.see("Your answer"); t.key("No, reset at once\n")
chk("the question is answered from the live view, and the same job goes on", ok and t.see("Planning") and recs()[0]["answers"][0]["answer"] == "No, reset at once", t.buf)
time.sleep(1.5); t.key("s"); ok = t.see("Stop it?"); t.key("n\n"); chk("  stop asks first, and no means no", ok and t.see("Planning") and recs()[0]["status"] == "running", t.buf)
t.key("s"); ok = t.see("Stop it?"); t.key("y\n"); chk("  yes stops it", ok and t.see("You stopped it") and recs()[0]["status"] == "stopped", t.buf)
script(READY, RULING, BUILD, ITEMS)
t.key("c"); ok = t.see("Continue?"); t.key("y\n"); chk("continue goes on to the end: Ready for you", ok and t.see("Ready for you", 120) and recs()[0]["status"] == "awaiting-review", t.buf)
t.key("\n"); chk("  Enter opens it: the checks, the cost and the command that shows the change", t.see("Press Reset: the count shows 0") and t.see("d see the change", 3) and not t.see("Human review", 1), t.buf)
t.key("d"); chk("  d shows the change itself, and leaving it comes back here", t.see("return 0") and (t.key("q") or t.see("Ready for you")), t.buf)
t.key("q"); ok = t.see("Needs you"); t.key("q"); chk("  q goes back, then quits, and the terminal is as it was", ok and t.end() == 0)
chk("the whole way used one job and never touched the default branch", len(recs()) == 1 and subprocess.run(["git", "-C", T + "/work", "log", "--oneline", "main"], capture_output=True, text=True).stdout.count("\n") == 2)
def qd(*a, cwd=T + "/work", inp="", **env):
    p = subprocess.run(["bash", T + "/bin/qtdeck", "work", *a], cwd=cwd, input=inp, capture_output=True, text=True, env={**os.environ, **env}); return p.returncode, p.stdout, p.stderr
rc, out, err = qd("show", cid)
chk("show is the same text without the live view, at most 80 wide but for the commands", rc == 0 and "Ready for you" in out and "return 0" not in out and ESC not in out and "git -C" in out and "$0." in out and all(len(l) <= 80 for l in out.splitlines() if "git -C" not in l and "qtdeck" not in l), out + err)
f = json.load(open(T + "/state/cycles/%s.json" % cid)); f["findings"] = [{"severity": "major", "file": "app.py", "line": 2, "title": "Wrong " + ESC + "[2Jzero"}]; json.dump(f, open(T + "/state/cycles/%s.json" % cid, "w"))
chk("  and names the commands that show and keep the change", "See the change" in out and "...ticket/1-" in out and " merge ticket/1-" in out, out)
chk("  what the reviewers found is listed, and cannot steer the terminal; part of the id is enough", "[major] app.py:2  Wrong zero" in qd("show", cid[-6:])[1] and ESC not in qd("show", cid)[1], qd("show", cid[-6:]))
chk("  an id that is not there, or fits two jobs, says so", qd("show", "nosuch")[0] == 2 and "no job" in qd("show", "nosuch")[2])
# ---- 4
script(DRAFT, READY, RULING, BUILD, ITEMS)
K.local_add("tp", [{"title": "Small limit", "body": "b", "acceptance": ["c"]}])
subprocess.run(["bash", T + "/bin/qtdeck", "cycle", "tp", "--ticket", "2", "--apply"], env={**os.environ, "QUARTERDECK_CYCLE_BUDGET": "1.02"}, capture_output=True)
r2 = [r for r in recs() if r["ticket"] == 2][0]
open(T + "/config/quarterdeck.env", "a").write('\nQUARTERDECK_CYCLE_BUDGET="1.02"\n')          # the limit set in Settings
t = Term(); ok = t.see("Reached your limit"); t.key("c"); ok = ok and t.see("New limit"); t.key("0.01\n")
chk("a job at its limit asks for a new one; one below what it has cost is refused", ok and t.see("more than") and [r for r in recs() if r["ticket"] == 2][0]["status"] == "stopped-ceiling", t.buf)
t.key("\n"); t.see("Needs you"); t.key("c"); t.see("New limit"); t.key("5\n")
done = until(lambda: next((r for r in recs() if r["ticket"] == 2 and r["status"] == "awaiting-review"), None))
chk("  with a higher one that job goes on, over the limit in Settings, and keeps it", r2["status"] == "stopped-ceiling" and done and done["budget"]["ceiling"] == 5, t.buf)
t.key("q"); t.end()
K.local_add("tp", [{"title": "Not wanted", "body": "b", "acceptance": ["c"]}])
json.dump({**[r for r in recs() if r["ticket"] == 2][0], "id": "cyc-tp-t3-9", "ticket": 3, "title": "Not wanted", "status": "failed", "branch": None}, open(T + "/state/cycles/cyc-tp-t3-9.json", "w"))
t = Term(); ok = t.see("Not wanted"); t.key("x"); ok = ok and t.see("Put it away?"); t.key("y\n")
chk("a job you do not want is put away after a yes: it leaves the list, its record stays", ok and t.see("Put away.") and [r["ticket"] for r in W.rows("tp")] == [2, 1] and len(recs()) == 3, t.buf)
t.key("q"); t.end()
# ---- 5
rc, out, err = qd()
chk("with no terminal it prints the list once, as plain text", rc == 0 and "Needs you" in out and "Add a reset button" in out and ESC not in out and all(len(l) <= 80 for l in out.splitlines()), out + err)
t = Term(NO_COLOR="1"); code = t.end(); chk("NO_COLOR in a terminal: the same plain text, no escape codes", code == 0 and "Add a reset button" in t.buf and ESC not in t.buf, repr(t.buf))
rc, out, err = qd("--json"); j = json.loads(out)
chk("--json: what needs you and what is in progress, with the same words", sorted(j) == ["in_progress", "needs_you"] and [(x["ticket"], x["says"]) for x in j["needs_you"]] == [(2, "Ready for you"), (1, "Ready for you")], out)
git = lambda *a: subprocess.run(["git", "-C", T + "/work", *a], capture_output=True, text=True, check=True)
git("merge", "-q", "--ff-only", K.get("tp", 1)["branch"]); git("branch", "-D", K.get("tp", 2)["branch"])
chk("  a branch you merged or deleted no longer needs you", json.loads(qd("--json")[1])["needs_you"] == [], qd("--json"))
n = len(open(T + "/claude-calls").read().splitlines())
rc, out, err = qd("do", "it", cwd=T + "/other/sub"); chk("the project is the one of the current folder; one that does not allow this is told how, before anything is spent", rc == 1 and "qtdeck enable other cycle" in err, err)
rc, out, err = qd("do", "it", cwd=T); chk("  outside every project it asks which", rc == 2 and "--project" in err, err)
chk("  neither asked a model", len(open(T + "/claude-calls").read().splitlines()) == n)
rc, out, err = qd("another", "one", "--project", "tp", cwd=T); chk("with nobody to say yes, the draft is kept and nothing starts", rc == 0 and "draft" in out and "ticket file tp d" in out and len(recs()) == 3, out + err)
# ---- 6: throwing away what was built
script(DRAFT, READY, RULING, BUILD, ITEMS); open(T + "/config/quarterdeck.env", "a").write('\nQUARTERDECK_CYCLE_BUDGET="15"\n')
n4 = K.local_add("tp", [{"title": "Throw me away", "body": "b", "acceptance": ["c"]}])[0]["id"]
subprocess.run(["bash", T + "/bin/qtdeck", "cycle", "tp", "--ticket", str(n4), "--apply"], capture_output=True)
b4 = K.get("tp", n4)["branch"]; there = lambda: subprocess.run(["git", "-C", T + "/work", "rev-parse", "-q", "--verify", "refs/heads/" + b4], capture_output=True, text=True).stdout.strip()
built = there(); git("branch", "-f", b4, git("commit-tree", b4 + "^{tree}", "-p", b4, "-m", "mine, about Quarterdeck").stdout.strip())
t = Term(); ok = t.see("Throw me away"); t.key("r")
chk("a branch with a commit of yours on it is not thrown away, whatever its message says", ok and t.see("left alone") and there() not in ("", built), t.buf)
t.key("q"); t.end(); git("branch", "-f", b4, built); git("worktree", "add", "-q", T + "/wt-r", b4)
t = Term(); ok = t.see("Throw me away"); t.key("r"); ok = ok and t.see("and what was built"); t.key("y\n")
chk("  nor is one that is checked out", ok and t.see("Not done:") and there() == built, t.buf)
t.key("q"); t.end(); git("worktree", "remove", "-f", T + "/wt-r")
t = Term(); ok = t.see("Throw me away"); t.key("r"); ok = ok and t.see("and what was built"); t.key("n\n"); ok = ok and t.see("r throw away")
chk("  without a yes it stays", ok and there() == built, t.buf)
t.key("r"); t.see("and what was built"); t.key("y\n")
chk("  with a yes the branch goes, the ticket can be built again, and the way back is shown", t.see(b4 + " " + built[:12]) and there() == "" and K.get("tp", n4)["status"] == "open" and n4 not in [r["ticket"] for r in W.rows("tp")], t.buf)
t.key("\n"); t.see("Thrown away."); t.key("q"); t.end()
sys.exit(1 if fails else 0)
PY
python3 "$T/t.py"; rc=$?
ck "every check of the terminal ran to the end" '[ "$rc" = 0 ]'
ck "qtdeck help leads with work" 'bash "$T/bin/qtdeck" help | sed -n 3p | grep -q "^  work "'
st_done
