#!/bin/bash
# The surveyor reads the pull request's own head, in a throwaway worktree, whatever the owner's checkout is on. When that head cannot be had, or is not
# the one GitHub reported, it reviews nothing. Run against stand-ins for the model (whose hook records what the working folder held) and gh, and a real
# git repository of invented files.
source "$(dirname "${BASH_SOURCE[0]}")/selftest-lib.sh"
st_init surveyor
st_repo
st_file src/calc.js 'BASE VERSION'; st_commit
st_pr 1 feat-one src/calc.js 'PR VERSION' src/new.js 'ONLY IN THE PR'
st_pr 2 feat-two src/two.js 'SECOND PR'
st_registry '["surveyor"]'
# the owner is busy with something else: another branch, another version of the same file, and work not committed yet
(cd "$T/work" && git checkout -q -b owner-work && echo 'OWNER VERSION' > src/calc.js && git commit -qam owner && echo 'NOT COMMITTED' > src/calc.js && echo mine > notes.txt)
st_reply default 'FINDINGS_JSON: []
ADR: searched none
VERDICT: CLEAN'
cat > "$T/claude-hook" <<'H'
#!/bin/bash
{ pwd -P; cat src/calc.js src/new.js src/two.js 2>&1; echo; } >> "$QUARTERDECK_DIR/seen"
[ ! -f "$QUARTERDECK_DIR/stop-it" ] || kill -TERM "$(cat "$QUARTERDECK_DIR/state/surveyor-tp-1.lock/pid")"
H
chmod +x "$T/claude-hook"
owner() { git -C "$T/work" symbolic-ref HEAD; git -C "$T/work" rev-parse HEAD; git -C "$T/work" status --porcelain; cat "$T/work/src/calc.js" "$T/work/notes.txt"; }
fresh() { rm -f "$T/seen" "$T/gh-calls" "$T/state/reviewed.json" "$T/stop-it"; rm -rf "$T/state/findings"; : > "$T/claude-calls"; echo '[]' > "$T/state/runs.json"; }
no_worktree() { [ "$(git -C "$T/work" worktree list | wc -l | tr -d ' ')" = 1 ] && [ -z "$(find "$T/workspace" -mindepth 1 -maxdepth 1 -type d)" ]; }
nothing_reviewed() { [ "$(last_verdict)" = ERROR ] && [ ! -s "$T/claude-calls" ] && no_gh_writes && [ ! -d "$T/state/findings" ] && [ "$(jq length "$T/state/reviewed.json")" = 0 ]; }
refs() { git -C "$T/work" for-each-ref; cat "$T/work/.git/FETCH_HEAD" 2>/dev/null; }
before=$(owner); refs_before=$(refs)

# ---- what the reviewer sees ------------------------------------------------------------------------------------------
fresh; st_duty surveyor --pr 1 --apply
ck "the reviewer sees the pull request's version of a changed file, not the owner's" 'grep -q "PR VERSION" "$T/seen" && ! grep -qE "OWNER VERSION|NOT COMMITTED|BASE VERSION" "$T/seen"'
ck "  and the file the pull request adds" 'grep -q "ONLY IN THE PR" "$T/seen"'
ck "  the review is recorded for that head" '[ "$(last_verdict)" = CLEAN ] && [ "$(jq -r .head "$T/state/findings/tp-pr1-surveyor.json")" = "$(jq -r .headRefOid "$T/ghdata/pr-1.json")" ]'
ck "  no worktree is left" 'no_worktree'
ck "  the owner's branch, commit and uncommitted files are unchanged" '[ "$(owner)" = "$before" ]'
ck "  its refs too, and FETCH_HEAD, which every other reviewer of a cycle fetches into at the same moment" '[ "$(refs)" = "$refs_before" ]'
named=$(head -1 "$T/seen")
ck "no duty reads a pull request's head through FETCH_HEAD, and each drops the ref of its own it used" '! grep -n "\(worktree_at\|rev-parse\).*FETCH_HEAD" "$REAL"/duties/*.sh && for f in $(grep -l "pull/\$[A-Za-z]*/head" "$REAL"/duties/*.sh); do grep -q "update-ref -d" "$f" || { echo "$f"; exit 1; }; done'

# ---- a sweep: one pull request that cannot be fetched does not stop the others ----------------------------------------------
echo '[{"number":3,"author":{"login":"a"},"authorAssociation":"OWNER","updatedAt":"3"},{"number":2,"author":{"login":"a"},"authorAssociation":"OWNER","updatedAt":"2"},{"number":1,"author":{"login":"a"},"authorAssociation":"OWNER","updatedAt":"1"}]' > "$T/ghdata/pr-list.json"
jq '.number = 3' "$T/ghdata/pr-1.json" > "$T/ghdata/pr-3.json"                          # GitHub lists it, origin has no refs/pull/3/head
fresh; st_duty surveyor --apply
ck "a sweep reads each pull request at its own head, and goes on past one it cannot fetch" '[ "$(jq -r "map(.verdict) | join(\" \")" "$T/state/runs.json")" = "ERROR CLEAN CLEAN" ] && grep -q "SECOND PR" "$T/seen" && grep -q "ONLY IN THE PR" "$T/seen"'
ck "  in a folder of its own, so a sweep and a named review of one pull request never remove each other's" '[ -n "$named" ] && [ "$named" != "$T/work" ] && ! grep -qxF "$named" "$T/seen"'
ck "  no worktree is left, and the owner's checkout is unchanged" 'no_worktree && [ "$(owner)" = "$before" ]'

# ---- no head, or not the head GitHub reported: nothing is reviewed -------------------------------------------------------------
fresh; st_duty surveyor --pr 3 --apply
ck "a failed fetch: ERROR, no model asked, nothing posted or marked as reviewed" 'nothing_reviewed && grep -q "could not check out" <<<"$(last_detail)"'
ck "  no worktree is left" 'no_worktree'
cp "$T/ghdata/pr-1.json" "$T/pr-1.bak"; jq '.headRefOid = "1111111111111111111111111111111111111111"' "$T/pr-1.bak" > "$T/ghdata/pr-1.json"
fresh; st_duty surveyor --pr 1 --apply
ck "a head that moved: ERROR, no model asked, nothing posted or marked as reviewed" 'nothing_reviewed && grep -q "moved" <<<"$(last_detail)"'
ck "  no worktree is left, and the owner's checkout is unchanged" 'no_worktree && [ "$(owner)" = "$before" ]'
cp "$T/pr-1.bak" "$T/ghdata/pr-1.json"

# ---- a change that is only in this checkout -------------------------------------------------------------------------------
LOCAL=$(jq -r .headRefOid "$T/ghdata/pr-1.json")
fresh; st_duty surveyor --diff main --head "$LOCAL" --apply
ck "a local branch: the reviewer reads that commit and its diff, and the findings file names it" '[ "$(last_verdict)" = CLEAN ] && grep -q "ONLY IN THE PR" "$T/seen" && ! grep -q "OWNER VERSION" "$T/seen" && jq -r .prompt "$T/claude-calls" | grep -q "^+PR VERSION" && [ "$(jq -r .head "$T/state/findings/tp-diff-${LOCAL:0:12}-surveyor.json")" = "$LOCAL" ]'
ck "  GitHub is not asked or told anything, and nothing is left behind" '[ ! -s "$T/gh-calls" ] && no_worktree && [ "$(refs)" = "$refs_before" ] && [ "$(owner)" = "$before" ]'
st_duty surveyor --diff main; ck "  --diff without a full commit id in --head is refused" '[ "$RC" != 0 ] && grep -q "full commit id" <<<"$OUT"'
st_duty surveyor --diff "--output=x" --head "$LOCAL"; ck "  and so is a base that is not a name" '[ "$RC" != 0 ] && grep -q "branch or commit name" <<<"$OUT"'

# ---- stopped half way ---------------------------------------------------------------------------------------------------
fresh; touch "$T/stop-it"; st_duty surveyor --pr 1 --apply
ck "stopped during the review: no worktree, ref or lock is left" '[ "$(refs)" = "$refs_before" ] && [ -s "$T/seen" ] && [ "$RC" != 0 ] && no_worktree && [ ! -d "$T/state/surveyor-tp-1.lock" ]'
st_done
