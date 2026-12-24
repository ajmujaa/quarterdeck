#!/bin/bash
# The duties that plan (purser, dev panel, planner, foreman, harbourmaster) read the project's default branch, the code a build starts from, and never
# whatever the owner's checkout has open. A panel or a joiner pointed at local files keeps the live checkout and says which branch that is.
# Run against stand-ins for the model (whose hook records what the working folder held), gh and the board, and a real git repository of invented files.
# What the model answers does not matter here: only what it could read, and what is left behind.
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
st_skip_if_nested_sandbox selftest-basebranch
st_init purser panel planner foreman harbourmaster joiner shipwright
cp "$REAL"/bin/{plan.py,tickets.py} "$T/bin/"
st_registry '["purser","panel","planner","foreman","harbourmaster","joiner","shipwright"]' '{"board":{"number":1,"owner":"x"}}'
st_repo
st_file code.txt 'OLD MAIN'; st_commit; OLD=$(git -C "$T/work" rev-parse HEAD)
git clone -q "$T/origin.git" "$T/other"; (cd "$T/other" && printf 'NEW MAIN' > code.txt && git add -A && git commit -qm new && git push -q origin HEAD:main)      # someone else moved the default branch: only a fetch sees it
(cd "$T/work" && git checkout -q -b owner-work && printf 'OWNER BRANCH' > code.txt && git commit -qam owner && printf 'NOT COMMITTED' > code.txt && echo mine > notes.txt)
st_issue 7 "Add a reset button" "A button that sets the counter to zero."
printf '# Findings\n\n1. The counter does not reset.\n' > "$T/findings.md"
cat > "$T/bin/board.py" <<'PY'
import json, sys
if sys.argv[1] == "snapshot":
    print(json.dumps({"columns": {"todo": "Backlog", "ready": "Ready", "doing": "In Progress", "review": "In Review", "done": "Done"},
                      "fields": [{"name": "Status", "options": [{"name": "Backlog"}, {"name": "Done"}]}],
                      "items": [{"number": 7, "title": "Add a reset button", "type": "Issue", "item_id": "I7", "status": "Backlog", "state": "OPEN", "open_prs": []}], "missing_from_board": []}))
elif sys.argv[1] == "text":
    print("#7 Backlog open")
PY
(cd "$T/bin" && QUARTERDECK_HOME="$T" python3 -c 'import tickets; tickets.local_add("tp", [{"title": "Add a reset button", "body": "b", "acceptance": ["it resets"]}])')
st_reply default 'nothing that parses'
cat > "$T/claude-hook" <<'H'
#!/bin/bash
{ cat code.txt; echo; pwd -P; } >> "$QUARTERDECK_DIR/seen"
[ ! -f "$QUARTERDECK_DIR/stop-it" ] || kill -TERM "$(cat "$QUARTERDECK_DIR"/state/*.lock/pid)"
H
chmod +x "$T/claude-hook"
owner() { git -C "$T/work" symbolic-ref HEAD; git -C "$T/work" rev-parse HEAD; git -C "$T/work" status --porcelain; cat "$T/work/code.txt" "$T/work/notes.txt" "$T/work/.git/FETCH_HEAD" 2>/dev/null; git -C "$T/work" for-each-ref refs/quarterdeck; }
before=$(owner)
clean() { [ "$(git -C "$T/work" worktree list | wc -l | tr -d ' ')" = 1 ] && [ -z "$(find "$T/workspace" -name 'wt-*')" ] && [ -z "$(ls -d "$T"/state/*.lock 2>/dev/null)" ] && [ "$(owner)" = "$before" ]; }
saw() { [ -s "$T/seen" ] && [ "$(grep -E 'MAIN|OWNER|COMMITTED' "$T/seen" | sort -u)" = "$1" ]; }
run() { rm -f "$T/seen"; st_duty "$@"; }

# ---- the five duties, on the default branch as it is on origin now ---------------------------------------------------------
reads_base() { # reads_base <label> <duty> <args...>
  local label=$1; shift; run "$@"
  ck "$label reads the default branch as origin has it, not the owner's branch or uncommitted work" 'saw "NEW MAIN"'
  ck "  and leaves no worktree, ref or lock, and the owner's checkout as it was" 'clean'
}
reads_base "the purser" purser --issue 7
reads_base "the dev panel on an issue" panel --panel dev --issue 7 --seats shipwright,inspector
reads_base "the dev panel on a local ticket" panel --panel dev --ticket 1 --seats shipwright,inspector
reads_base "the planner, drafting tickets from a request," planner --request "Add a reset button"
reads_base "the planner, on the board," planner
reads_base "the foreman" foreman --from "$T/findings.md"
reads_base "the harbourmaster" harbourmaster

# ---- pointed at local files: the live checkout, and it says so ---------------------------------------------------------------
run panel --panel design --target code.txt --seats shipwright,inspector
ck "a panel with --target keeps the live checkout and prints its branch" 'saw "NOT COMMITTED" && grep -q "your checkout.*owner-work" <<<"$OUT" && clean'
run joiner --path code.txt
ck "the joiner keeps the live checkout and prints its branch" 'saw "NOT COMMITTED" && grep -q "your checkout.*owner-work" <<<"$OUT" && clean'

# ---- a cycle pins one commit: the plan and the build read it, even when the default branch has moved since ------------------------
export QUARTERDECK_BASE_COMMIT="$OLD"
run purser --issue 7; ck "with a commit pinned by a cycle, the purser reads that commit" 'saw "OLD MAIN" && clean'
run panel --panel dev --issue 7 --seats shipwright,inspector; ck "  the dev panel too" 'saw "OLD MAIN" && clean'
run shipwright --issue 7; ck "  and the shipwright builds from it" 'saw "OLD MAIN"'; rm -f "$T"/workspace/wt-tp-7.*      # the shipwright's own note on its worktree
export QUARTERDECK_BASE_COMMIT=1111111111111111111111111111111111111111
run purser --issue 7; ck "  a pinned commit that is not there stops the run: no other code is read instead" '[ ! -s "$T/seen" ] && [ "$RC" != 0 ] && clean'
unset QUARTERDECK_BASE_COMMIT

# ---- stopped half way -------------------------------------------------------------------------------------------------------
for d in "purser --issue 7" "panel --panel dev --issue 7 --seats shipwright,inspector" "planner --request x" "planner" "foreman --from $T/findings.md" "harbourmaster"; do
  touch "$T/stop-it"; run $d; rm -f "$T/stop-it"
  ck "stopped during the model call, ${d%% --*} leaves no worktree, ref or lock" 'saw "NEW MAIN" && clean'
done

# ---- no network, and no origin at all --------------------------------------------------------------------------------------------
mv "$T/origin.git" "$T/gone.git"
run purser --issue 7; ck "the fetch fails: the last copy of the default branch here is read" 'saw "NEW MAIN" && clean'
git -C "$T/work" remote remove origin; before=$(owner)
run purser --issue 7; ck "no origin: the local default branch is read, still not the owner's branch" 'saw "OLD MAIN" && clean'
git -C "$T/work" branch -qm main trunk
run purser --issue 7; ck "no default branch to be found: it reads the checkout as it is, and says so" 'saw "NOT COMMITTED" && grep -q "your checkout.*owner-work" <<<"$OUT"'
st_done
