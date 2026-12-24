#!/bin/bash
# Attach asks once whether Quarterdeck may build tickets in this project, and one yes is enough: no config edit and no second command. Asked only
# where a build is possible (a verify command exists), only of a person at a terminal, and only a plain yes counts. Invented folders, no model, no network.
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
H="$T/home"; mkdir -p "$H/projects"; export HOME="$H" QUARTERDECK_HOME="$T/data" QUARTERDECK_PROJECT_ROOTS="$H/projects"; unset QUARTERDECK_DIR QUARTERDECK_CYCLE_BUDGET PROJECTS_FILE
mkdir -p "$T/data/config" "$T/data/logs" "$T/data/state"; touch "$T/data/.quarterdeck-home"
for n in one two three four five six; do
  mkdir -p "$H/projects/$n"; printf '{"name":"%s","scripts":{"test":"node --test"}}\n' "$n" > "$H/projects/$n/package.json"
  git -C "$H/projects/$n" init -q -b main; git -C "$H/projects/$n" add -A; git -C "$H/projects/$n" -c user.name=t -c user.email=t@example.com commit -qm base
done
printf 'just notes\n' > "$H/projects/six/notes.txt"; rm "$H/projects/six/package.json"
reg() { jq -r ".[\"$1\"]$2" "$T/data/config/projects.json"; }
attach() { OUT=$(python3 "$REAL/bin/attach.py" "$H/projects/$1" "${@:2}" </dev/null 2>&1); RC=$?; }
at_terminal() { # at_terminal <answer> <args...>: the same command with a person at the terminal
  OUT=$(ANSWER="$1" python3 - "$REAL/bin/attach.py" "$H/projects/$2" "${@:3}" <<'PY'
import os, pty, sys
sent = []
def read(fd):
    d = os.read(fd, 65536)
    sent.append(d)
    if b"per ticket. [y/N]" in b"".join(sent) and not getattr(read, "answered", False):
        read.answered = True
        os.write(fd, os.environ["ANSWER"].encode() + b"\n")
    return d
sys.exit(os.waitstatus_to_exitcode(pty.spawn([sys.executable] + sys.argv[1:], read, lambda fd: b"")))
PY
  ); RC=$?
}
ALLOWED='.cycle == true and (.duties | contains(["purser","panel","shipwright","caulker","surveyor","inspector"]))'

at_terminal y one --apply
ck "at a terminal, attach asks whether tickets may be built here, and names the limit" 'grep -q "Let Quarterdeck build tickets here? It stops at about \$15 per ticket" <<<"$OUT"'
ck "  one yes: cycles are allowed and the whole crew a ticket needs is on, the caulker too" '[ "$(reg one " | $ALLOWED")" = true ]'
ck "  the checklist then shows Cycles as done, and no next step asks for an enable" 'grep -qi "cycles.*allowed" <<<"$OUT" && ! grep -q "qtdeck enable one cycle" <<<"$OUT"'
printf 'QUARTERDECK_CYCLE_BUDGET="4.5"\n' > "$T/data/config/quarterdeck.env"
at_terminal "" two --apply
ck "Enter alone is a no: registered, cycles off; and the limit named is your own" '[ "$(reg two .cycle)" = null ] && grep -q "about \$4.5 per ticket" <<<"$OUT"'
at_terminal nope three --apply; ck "  so is anything that is not yes" '[ "$(reg three .cycle)" = null ] && [ "$(reg three .path)" != null ]'
attach four --apply
ck "with no person at a terminal nothing is asked and nothing is allowed" '[ "$RC" = 0 ] && ! grep -q "Let Quarterdeck build" <<<"$OUT" && [ "$(reg four .cycle)" = null ]'
attach five --cycles; ck "--cycles without --apply changes nothing" '[ "$RC" = 0 ] && [ "$(reg five "")" = null ]'
attach five --apply --cycles; ck "  with --apply it is the yes, for a script" '[ "$RC" = 0 ] && [ "$(reg five " | $ALLOWED")" = true ]'
at_terminal y six --apply; ck "no verify command: it is not asked, since nothing could be built" '! grep -q "Let Quarterdeck build" <<<"$OUT" && [ "$(reg six .cycle)" = null ]'
attach six --apply --cycles; ck "  and --cycles says what is missing" 'grep -q "needs a verify command" <<<"$OUT"'
python3 "$REAL/bin/attach.py" enable two cycle >/dev/null 2>&1
ck "qtdeck enable <project> cycle turns on the same crew" '[ "$(reg two " | $ALLOWED")" = true ]'
st_done
