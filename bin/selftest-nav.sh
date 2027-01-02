#!/bin/bash
# Navigation on the dashboard: the address holds the page, the project and the open job, so Back, Forward, a reload and a pasted link work.
# A real dashboard runs on a free port in a throwaway Quarterdeck (the program tree is copied, the data folder is a temp folder with the
# .quarterdeck-home marker, HOME is a temp folder), paired through its one-time link. No network, no model, no GitHub: nothing here calls any of them.
# The data folder is seeded with two projects, two jobs (one awaiting review, one that had nothing to build), a failed run and two schedules that are not due.
#
#   1  the address as served: the page is the same for every path and the hash never reaches the server
#   2  the page, in a headless browser (skipped, saying so, when this machine has none): pairing, four pages and Back, Forward, reload, a job's address, old, unknown and
#      hostile addresses, the refresh adds no entry, the sign-in return, the schedules in Settings, type and widths on every page, the Brain's pinch
# QD_KEEP=1 keeps the throwaway folder; QD_KEEP_SHOTS=<folder> copies the pictures the page checks take there.
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
st_init
cp -R "$REAL"/bin/. "$T/bin/"; rm -rf "$T/bin/__pycache__" "$T/bin/integrations/__pycache__"
cp -R "$REAL/dashboard" "$T/dashboard"; cp -R "$REAL"/duties/. "$T/duties/"; cp -R "$REAL/packs" "$T/packs"
mkdir -p "$T/home" "$T/state/panels" "$T/state/cycles" && export HOME="$T/home" XDG_CONFIG_HOME="$T/home/.config"
export QUARTERDECK_HOME="$T" T REAL PYTHONDONTWRITEBYTECODE=1; touch "$T/.quarterdeck-home"
DASH=""
trap '[ -z "$DASH" ] || kill "$DASH" 2>/dev/null; [ -n "${QD_KEEP:-}" ] || rm -rf "$T"' EXIT

# ---- the seeded data folder ----
git init -q "$T/alpha-app"; git init -q "$T/beta-api"
printf '{"brain": true, "helm": true, "social": true}' > "$T/config/addons.json"        # the built-in add-ons on, as in a data folder from before
cat > "$T/config/projects.json" <<JSON
{"alpha-app": {"repo": "x/alpha-app", "path": "$T/alpha-app", "summary": "a made-up app", "default_branch": "main", "duties": ["panel", "surveyor"], "guardrails": [], "verify": "true", "cycle": true},
 "beta-api": {"repo": "x/beta-api", "path": "$T/beta-api", "summary": "a made-up api", "default_branch": "main", "duties": ["panel"], "guardrails": [], "verify": "true"}}
JSON
python3 - <<'PY'
import json, os
from datetime import datetime, timezone, timedelta
T = os.environ["T"]
now = datetime.now(timezone.utc)
iso = lambda m: (now - timedelta(minutes=m)).isoformat().replace("+00:00", "Z")
json.dump({"id": "20261001-0900-design-alpha-app", "project": "alpha-app", "discipline": "design", "mode": "review", "subject": "the settings page", "headline": "Three things worth fixing on the settings page",
           "status": "done", "phase": "ruled", "started": iso(90), "finished": iso(80), "seats": [{"name": "a"}, {"name": "b"}], "items": [], "stances": [],
           "ruling": [{"title": f"Fix {n}", "kind": "change", "tier": "routine", "claim": "c", "where": "w", "action": "a", "severity": "minor"} for n in (1, 2, 3)]},
          open(T + "/state/panels/20261001-0900-design-alpha-app.json", "w"))
def stage(i, title, duty, state, verdict, cost):
    return {"id": i, "title": title, "duty": duty, "state": state, "verdict": verdict, "detail": "", "cost": cost, "url": "", "runs": ["r"], "started": iso(60), "finished": iso(59)}
base = {"kind": "cycle", "project": "alpha-app", "apply": True, "cost": 2.5, "seconds": 300, "notes": [], "started": iso(70), "finished": iso(60)}
json.dump({**base, "id": "cyc-alpha-app-7-1", "issue": 7, "title": "Add a Reset button", "status": "awaiting-review", "final": "The pull request is open with no open findings.", "pr": "https://github.com/x/alpha-app/pull/9",
           "stages": [stage("purser", "Purser", "purser", "done", "READY", 0.5), stage("panel", "Dev panel", "panel", "done", "RULED", 1.0), stage("shipwright", "Shipwright", "shipwright", "done", "PR", 0.8),
                      {"id": "human", "title": "Human review", "duty": "human", "state": "waiting", "verdict": "WAITING", "cost": 0, "runs": [], "detail": ""}]},
          open(T + "/state/cycles/cyc-alpha-app-7-1.json", "w"))
json.dump({**base, "id": "cyc-alpha-app-8-1", "issue": 8, "title": "Rename a label", "status": "nothing", "final": "There was nothing to build.", "pr": None, "started": iso(50), "finished": iso(45),
           "stages": [stage("purser", "Purser", "purser", "done", "READY", 0.5), stage("panel", "Dev panel", "panel", "done", "RULED", 1.0)]},
          open(T + "/state/cycles/cyc-alpha-app-8-1.json", "w"))
json.dump([{"id": "s1", "project": "alpha-app", "duty": "surveyor", "args": [], "every": "6h", "at": "", "apply": False, "paused": True, "last_run": iso(5)},
           {"id": "s2", "project": "beta-api", "duty": "panel", "args": [], "every": "", "at": (now.astimezone() + timedelta(hours=12)).strftime("%H:%M"), "apply": False, "paused": False, "last_run": iso(0)}], open(T + "/state/schedules.json", "w"))
json.dump([{"at": iso(30), "project": "beta-api", "duty": "surveyor", "verdict": "ERROR", "detail": "the checks would not start"}], open(T + "/state/runs.json", "w"))
PY

PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
QUARTERDECK_DASHBOARD_PORT="$PORT" python3 "$T/bin/dashboard.py" > "$T/dash.log" 2>&1 &
DASH=$!
if ! st_http_up "http://127.0.0.1:$PORT/api/health"; then echo "  FAIL  the dashboard did not start: $(tail -3 "$T/dash.log" | tr '\n' ' ')"; exit 1; fi
newlink() { QUARTERDECK_DASHBOARD_PORT="$PORT" python3 "$T/bin/dashboard.py" link; }

# ---- 1. the address as served ----
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
HOME_URL="http://127.0.0.1:$PORT/"
CSP=$(curl -s -D - -o /dev/null "$HOME_URL" | grep -i '^content-security-policy' | tr -d '\r')
ck "the page is served at / and at /index.html, and the same page for a request that has a hash in it (the hash is never sent)" '[ "$(curl -s "$HOME_URL" | sed "s/nonce[=-][^ >]*//g" | md5sum)" = "$(curl -s "${HOME_URL}index.html" | sed "s/nonce[=-][^ >]*//g" | md5sum)" ] && [ "$(code "${HOME_URL}#/projects/mission/x")" = 200 ]'
ck "the Content-Security-Policy is the same as before: scripts from this server and the nonce only, no unsafe-inline and no unsafe-eval for scripts" 'grep -q "script-src .self. .nonce-" <<<"$CSP" && ! grep -Eq "script-src[^;]*(unsafe-inline|unsafe-eval)" <<<"$CSP"'
ck "no inline script without the nonce and no inline handler attribute in the page" 'python3 - "$REAL/dashboard/app.html" <<PY
import re, sys
h = open(sys.argv[1]).read()
tags = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>", h)
bad = [t for t in tags if "nonce=\"__QUARTERDECK_NONCE__\"" not in t]
handlers = re.findall(r"<[a-zA-Z][^>]*\son(?:click|load|error|hashchange|popstate|change|input)=", h)
sys.exit(1 if bad or handlers else 0)
PY'
ck "an unpaired request for the state is refused" '[ "$(code "${HOME_URL}api/state")" = 401 ]'

# ---- 2. the page ----
# st_have_browser asks bin/browse.mjs, which keeps Chromium's renderer sandbox on and so cannot start as root in a container; the page driver here
# launches the way bin/a11y-check.mjs does, so it is asked as well. When neither can start a browser the page checks are skipped, saying so.
if st_have_browser || node "$REAL/bin/nav-page.mjs" probe >/dev/null 2>&1; then
  mkdir -p "$T/shots"
  out=$(QD_LINK="$(newlink)" QD_LINK2="$(newlink)" QD_SHOTS="$T/shots" node "$REAL/bin/nav-page.mjs" 2>&1); rc=$?
  while IFS= read -r line; do
    case "$line" in
      "ok "*) printf '  ok    %s\n' "${line#ok }"; passed=$((passed + 1)) ;;
      *) printf '  FAIL  %s\n' "${line#FAIL }"; fails=$((fails + 1)) ;;
    esac
  done <<<"$out"
  ck "the page test ran to its end" '[ "$rc" = 0 ]'
  [ -z "${QD_KEEP_SHOTS:-}" ] || cp -R "$T/shots" "$QD_KEEP_SHOTS"
else
  st_skip_browser "the page checks (Back, Forward, reload, a job's address, hostile addresses, schedules, type and widths) are not run"
fi

st_done
