#!/bin/bash
# The Work page of the dashboard (assets/work.js, QUARTERDECK_UI=simple): a request becomes a draft, a draft becomes a job, a question is answered, a limit is raised.
# A real dashboard on a free port in a throwaway Quarterdeck, the fake model, a real git repository, no network and no real model.
#   1  GET /api/jobs and POST /api/ticket/start: the shapes and the refusals; the draft is kept when the job cannot start
#   2  without the setting nothing of it is served
#   3  the page in a headless browser, at 1280 and 390 pixels, by keyboard and in Demo mode (skipped, saying so, when this machine has none)
# QD_KEEP_SHOTS=<folder> copies the pictures there.
ST_PROVIDER=fake
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
st_init planner purser panel shipwright surveyor inspector
cp -R "$REAL"/bin/. "$T/bin/"; rm -rf "$T/bin/__pycache__" "$T/bin/integrations/__pycache__"
cp -R "$REAL/dashboard" "$T/dashboard"; cp -R "$REAL/packs" "$T/packs"
mkdir -p "$T/home" "$T/shots" "$T/state/cycles" && export HOME="$T/home" XDG_CONFIG_HOME="$T/home/.config" QUARTERDECK_HOME="$T" T REAL; touch "$T/.quarterdeck-home"
DASH=""; trap '[ -z "$DASH" ] || kill "$DASH" 2>/dev/null; [ -n "${QD_KEEP:-}" ] || rm -rf "$T"' EXIT
for n in shop quiet; do git init -q -b main "$T/$n"; printf 'def reset(n):\n    return n\n' > "$T/$n/app.py"; git -C "$T/$n" add -A; git -C "$T/$n" commit -q -m init; done
jq -n --arg t "$T" 'def p($n; $c; $d): {repo:"", path:($t + "/" + $n), default_branch:"main", duties:$d, guardrails:[], verify:"python3 -m py_compile app.py"} + {cycle:$c};
  {shop: p("shop"; true; ["planner","purser","panel","shipwright"]), quiet: p("quiet"; false; ["planner"])}' > "$T/config/projects.json"
export QUARTERDECK_FAKE_SCRIPT="$T/fake-script.json" QUARTERDECK_DAILY_BUDGET=100 QUARTERDECK_CALL_BUDGET=0.01 QUARTERDECK_CYCLE_BUDGET=15
cat > "$QUARTERDECK_FAKE_SCRIPT" <<'J'
[{"text": "TICKETS_JSON: {\"tickets\":[{\"title\":\"Add a reset button\",\"body\":\"It sets the counter to zero. <b>bold</b>\",\"acceptance\":[\"Press Reset and the counter shows 0\"]},{\"title\":\"Say when it was reset\",\"body\":\"A line under the button.\",\"acceptance\":[\"Press Reset and the time shows\"]}]}\nRESULT: DRAFTED 2 tickets"}]
J
python3 - <<'P'
import json, os
T = os.environ["T"]
def rec(n, status, **k):
    r = {"kind": "cycle", "id": f"cyc-shop-t{n}-1", "project": "shop", "issue": None, "ticket": n, "title": f"Job number {n}", "apply": True, "status": status, "started": "2026-01-05T08:00:00Z",
         "cost": 2.5, "budget": {"ceiling": 15}, "stages": [], "final": "", "pr": None, **k}
    json.dump(r, open(f"{T}/state/cycles/{r['id']}.json", "w"))
rec(91, "needs-human", question={"stage": "Shipwright", "text": "Which colour? <script>window.hacked=1</script>"})
rec(92, "stopped-ceiling", cost=15.2, final="stopped at the cycle ceiling: the next step did not fit.")
P
up() { # up <the setting>
  [ -z "$DASH" ] || { kill "$DASH" 2>/dev/null; wait "$DASH" 2>/dev/null; }
  PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()'); export QD_PORT="$PORT"
  QUARTERDECK_UI="$1" QUARTERDECK_DASHBOARD_PORT="$PORT" python3 "$T/bin/dashboard.py" > "$T/dash.log" 2>&1 & DASH=$!
  st_http_up "http://127.0.0.1:$PORT/api/health" || { echo "  FAIL  the dashboard did not start: $(tail -3 "$T/dash.log" | tr '\n' ' ')"; exit 1; }
}
up ""
ck "without the setting the page does not carry the Work page" '! curl -s "http://127.0.0.1:$PORT/" | grep '"'"'src=./assets/work.js'"'"' >/dev/null'
up simple
ck "with it, it does" 'curl -s "http://127.0.0.1:$PORT/" | grep '"'"'src=./assets/work.js'"'"' >/dev/null'
ck "an unpaired reader gets nothing from /api/jobs" '[ "$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORT/api/jobs")" = 401 ]'

( cd "$T/bin" && python3 - <<'P'
import json, os, sys
sys.path.insert(0, ".")
import dashboard as d, tickets as tk, work as w
bad = 0
def chk(label, cond):
    global bad; bad += not cond; print(("  ok    " if cond else "  FAIL  ") + label)
j = d.jobs_view()
chk("the jobs are the terminal's rows, and only a project that allows jobs is on", [x["id"] for x in j["jobs"]] and {x["id"] for x in j["jobs"]} == {x["id"] for x in w.rows()} and {p["name"]: p["on"] for p in j["projects"]} == {"shop": True, "quiet": False})
T1 = {"title": "One", "body": "b", "acceptance": ["the old check"]}
did = tk.draft_save("shop", "ask", [T1])["id"]
b = {"project": "shop", "draft": did, "size": "quick", "checks": ["a new check"], "confirm": True}
chk("a start without confirm, with another size, with checks that are no list, or on a project that is off, is refused and the draft stays",
    [d.ticket_start_api({**b, **x})[0] for x in ({"confirm": 1}, {"size": "huge"}, {"checks": "x"}, {"project": "quiet"}, {"checks": [" "]})] == [400] * 5 and [x["id"] for x in tk.drafts("shop")] == [did])
real, got = d.start_cycle, []
def refuse(*a): raise ValueError("no")
d.start_cycle = refuse
code = d.ticket_start_api(b)[0]
chk("a job that cannot start leaves the draft, so what was paid for is not lost", code == 400 and [x["id"] for x in tk.drafts("shop")] == [did])
d.start_cycle = lambda *a: got.append(a) or {"id": "cyc-x"}
code = d.ticket_start_api({**b, "checks": ["the last check"]})[0]
t = [x for x in tk.load("shop")["tickets"] if x["title"] == "One"]
chk("trying again starts it once, in the size asked, with the checks shown last, and then the draft is gone",
    code == 200 and len(t) == 1 and t[0]["acceptance"] == ["the last check"] and got == [("shop", None, True, t[0]["id"], "quick")] and not tk.drafts("shop"))
d.start_cycle = real
sys.exit(bool(bad))
P
) || fails=$((fails + 1))

if node "$REAL/bin/work-page.mjs" probe >/dev/null 2>&1; then
  LINK=$(QUARTERDECK_DASHBOARD_PORT="$PORT" python3 "$T/bin/dashboard.py" link)
  OUT=$(QD_LINK="$LINK" QD_SHOTS="$T/shots" QD_T="$T" node "$REAL/bin/work-page.mjs" 2>&1); RC=$?
  printf '%s\n' "$OUT" | sed -n -e 's/^ok /  ok    /p' -e 's/^FAIL /  FAIL  /p'
  nf=$(printf '%s\n' "$OUT" | grep -c '^FAIL '); fails=$((fails + nf))
  if [ "$RC" != 0 ] && [ "$nf" = 0 ]; then printf '  FAIL  the page test crashed: %s\n' "$(printf '%s\n' "$OUT" | tail -3 | tr '\n' ' ')"; fails=$((fails + 1)); fi
  ck "names, headings, contrast and labels pass the accessibility check, in both themes" 'env -u QUARTERDECK_DASHBOARD_PORT QUARTERDECK_UI=simple node "$REAL/bin/a11y-check.mjs" --views work 2>&1 | tail -1 | jq -e ".views == 4 and .issues == 0"'
  [ -z "${QD_KEEP_SHOTS:-}" ] || cp -R "$T/shots/." "$QD_KEEP_SHOTS"
else
  st_skip_browser "the Work page itself is not run"
fi
st_done
