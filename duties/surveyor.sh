#!/bin/bash
# surveyor — read a pull request and post findings as review comments.
#
# Contract: the model ends its reply with exactly two lines.
#   FINDINGS_JSON: [{"file","line","severity","title","body"}, ...]   ([] if clean)
#   VERDICT: CLEAN | FINDINGS <count>
# Nothing is posted unless both parse. The model never touches GitHub.
#
#   qtdeck run <p> surveyor [--pr 218] [--apply]
#   qtdeck run <p> surveyor --diff <base> --head <commit> [--apply]    a change that is only in this checkout (a local ticket's branch): with --apply
#                                                                     the findings go to state/findings/ and nothing goes to GitHub
set -uo pipefail
# quarterdeck: read-whole-file
# Everything below is one brace group, so bash reads this whole file before it
# runs any of it. Without that, bash reads a script as it goes, and a script
# edited while it runs resumes somewhere inside the new text: once, a fix opened
# a pull request and then recorded itself as "taken". The group closes on the
# last line of this file.
{
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../bin" && pwd)/lib.sh"

PROJECT="${QUARTERDECK_PROJECT:?run me through: qtdeck run <project> surveyor}"
WORKDIR="${QUARTERDECK_WORKDIR:?}"
LOG_FILE="$QUARTERDECK_HOME/logs/surveyor-$PROJECT.log"
REPO=$(project_get "$PROJECT" repo)
GH="${QUARTERDECK_GH:-gh}"
# Decisions on record, when this checkout has the Logkeeper's injector.
ADR_ON=0; ADR_BLOCK=""
if [ -f "$QUARTERDECK_DIR/bin/decisions.sh" ]; then source "$QUARTERDECK_DIR/bin/decisions.sh"; ADR_ON=1; fi

APPLY=0
PR="" DBASE="" DHEAD=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1 ;;
    --pr) PR="${2:-}"; need_num "--pr" "$PR"; shift ;;
    --diff) DBASE="${2:-}"; shift ;;
    --head) DHEAD="${2:-}"; shift ;;
    *) die "surveyor: unknown argument '$1'" ;;
  esac
  shift
done
[ "${QUARTERDECK_DRY_RUN:-1}" = 0 ] && APPLY=1

SOURCE_REPO_DIR="$WORKDIR" WT="" REF=""
if [ -n "$DBASE$DHEAD" ]; then
  [ -z "$PR" ] || die "surveyor takes --pr <number> or --diff <base> --head <commit>, not both"
  need_local_diff surveyor "$DBASE" "$DHEAD"
  PR="diff-${DHEAD:0:12}"                             # names the lock, the worktree and the findings file, as a number does for a pull request
fi
drop_wt() { # the review's throwaway worktree, and the ref it was fetched into
  [ "${BASH_SUBSHELL:-0}" = 0 ] && [ -n "$WT" ] || return 0
  safe_git -C "$SOURCE_REPO_DIR" worktree remove --force "$WT" >/dev/null 2>&1 || true
  [ -n "$DBASE" ] || safe_git -C "$SOURCE_REPO_DIR" update-ref -d "$REF" >/dev/null 2>&1 || true
  WT=""
}

# Keyed by the PR when one is named (two fixes on the same project, on
# different PRs, each get their own review); a sweep of every open PR has no
# single target, so it keeps one project-wide "sweep" lock — the same as
# today, just named. A sweep and a fix's own targeted review could in theory
# both land on the same PR; that is rare enough, and posts only a second
# comment rather than losing anything (each reads in its own worktree), that
# it is left alone here.
if [ -n "$PR" ]; then
  acquire_lock "surveyor-$PROJECT-$PR"
else
  acquire_lock "surveyor-$PROJECT-sweep"
fi
trap 'drop_wt; release_lock' EXIT

# Pick the work: one named PR, or every open PR not yet reviewed at its head SHA.
if [ -n "$PR" ]; then
  targets="$PR"
else
  # A sweep reviews what a person would want reviewed, newest activity first: not drafts, not bots (dependency updates have their own checks), and
  # only pull requests from people with a stake in the repository (owner, member, collaborator) unless QUARTERDECK_REVIEW_AUTHORS=all. A review
  # costs money, and on a public repository anyone can open a pull request. Merged and closed ones are not listed at all.
  case "${QUARTERDECK_REVIEW_AUTHORS:-trusted}" in all) everyone=true ;; trusted) everyone=false ;; *) die "surveyor: QUARTERDECK_REVIEW_AUTHORS is trusted or all" ;; esac
  targets=$(guard 60 "$GH" pr list -R "$REPO" --state open --limit 100 --json number,isDraft,author,authorAssociation,updatedAt \
    --jq "[.[] | select((.isDraft // false) | not) | select(((.author.is_bot // false) or ((.author.login // \"\") | endswith(\"[bot]\"))) | not)
          | select($everyone or ((.authorAssociation // \"\") | IN(\"OWNER\",\"MEMBER\",\"COLLABORATOR\")))]
          | sort_by(.updatedAt // \"\") | reverse | .[].number" 2>>"$LOG_FILE")
fi
MAXN="${QUARTERDECK_MAX_ITEMS:-5}"; [[ "$MAXN" =~ ^[0-9]+$ ]] && [ "$MAXN" -gt 0 ] || MAXN=5
reviewed_n=0
[ -n "${targets:-}" ] || { say "quarterdeck: no open pull requests on $REPO"; log "$PROJECT: nothing to review"; exit 0; }

SEEN="$QUARTERDECK_HOME/state/reviewed.json"
[ -f "$SEEN" ] || echo '{}' > "$SEEN"

for num in $targets; do
  if [ -n "$DBASE" ]; then
    what="@${DHEAD:0:8}" subject="the change on a local branch" files="$PROJECT-$num"
    meta=$(jq -nc --arg t "$(safe_git -C "$SOURCE_REPO_DIR" log -1 --format=%s "$DHEAD")" --arg h "$DHEAD" '{title:$t, headRefOid:$h}')
  else
  what="#$num" subject="pull request #$num of $REPO" files="$PROJECT-pr$num"
  meta=$(guard 60 "$GH" pr view "$num" -R "$REPO" --json number,title,headRefOid,state 2>>"$LOG_FILE") || {
    log "$PROJECT$what: could not read PR"; continue; }
  fi
  sha=$(jq -r .headRefOid <<<"$meta")
  title=$(jq -r .title <<<"$meta")
  key="$REPO$what@${sha:0:12}"

  # A report-only pass remembers what it read, or a report-only schedule
  # re-reads every open PR at the same commit every time it fires — a model call
  # each, producing nothing anyone sees. An --apply run still reviews anything
  # only ever seen in report-only mode, because nothing was posted for it.
  if [ "$APPLY" = 1 ]; then seen='has($k) and ((.[$k].dry // false) | not)'; else seen='has($k)'; fi
  if [ -z "$PR" ] && jq -e --arg k "$key" "$seen" "$SEEN" >/dev/null; then
    log "$PROJECT$what: already reviewed at $sha"; continue
  fi

  # A sweep stops after MAXN reviews a run, counted after the ones already reviewed are skipped, so old reviewed pull requests never use up the slots.
  if [ -z "$PR" ] && [ "$reviewed_n" -ge "$MAXN" ]; then log "$PROJECT: reached $MAXN reviews this run; the rest wait for the next"; break; fi
  reviewed_n=$((reviewed_n + 1))
  working_on "$([ -n "$DBASE" ] || echo "PR ")$what — $title"
  say "quarterdeck: reviewing ${REPO:-$PROJECT}$what — $title"
  export QUARTERDECK_RUN_ID="$(tr '/' '_' <<<"${REPO:-$PROJECT}")-${num}-${sha:0:8}"

  # The harness picks the records of decisions this review is shown, from the paths in the diff and the words in the title.
  ADR_SPEC=""; ADR_NOTE=""; GRAPH_BLOCK=""
  if [ "$ADR_ON" = 1 ]; then
    if [ -n "$DBASE" ]; then names=$(safe_git -C "$SOURCE_REPO_DIR" diff --no-ext-diff --name-only "$DBASE...$DHEAD" 2>>"$LOG_FILE")
    else names="$(guard 60 "$GH" pr diff "$num" -R "$REPO" --name-only 2>>"$LOG_FILE" || true)"; fi
    adr_block "$PROJECT" "$(project_get "$PROJECT" default_branch main)" "$names" "$title"
    ADR_SPEC=$'ADR: <cites ADR n | matches ADR n | searched <records>>\n'
    graph_block "$PROJECT" "$(project_get "$PROJECT" default_branch main)" "$names"
  fi

  prompt="$(preamble "$PROJECT")

Review $subject at depth ${QUARTERDECK_REVIEW_EFFORT:-medium}.

The diff is below, read by the harness (you have no gh and no git). Read the surrounding
code in the working folder before judging anything. Report only defects this diff introduces: a wrong result, a crash, a
security or data-integrity hole, a broken contract with another part of the
system. Pre-existing debt, style preference and refactor wishes are not
findings. Prefer three real findings over ten padded ones; zero is a normal and
good outcome.
${ADR_BLOCK:-}${GRAPH_BLOCK:-}
$(if [ -n "$DBASE" ]; then wt_diff "$SOURCE_REPO_DIR" "$DBASE" "$DHEAD" | untrusted "diff of the local branch"; else pr_diff_text "$REPO" "$num" | untrusted "diff of pull request $what"; fi)

End your reply with exactly these lines and nothing after them:
FINDINGS_JSON: <one-line JSON array; [] when clean. Each item: {\"file\":\"path from repo root\",\"line\":<line on the NEW side of the diff>,\"severity\":\"critical|major|minor\",\"title\":\"one short claim\",\"body\":\"markdown: the failure scenario, then the fix\"}>
${ADR_SPEC}VERDICT: CLEAN
  or
VERDICT: FINDINGS <count>"

  # The reviewer reads the pull request's own head, never whatever branch the owner's checkout is on.
  # A sweep and a named review hold different locks, so each has its own folder: neither may remove the one the other is reading.
  WT="$QUARTERDECK_HOME/workspace/wt-survey-${PROJECT}-${PR:-sweep-$num}"
  # Fetched into a ref of its own, not FETCH_HEAD: a cycle's reviewers fetch in this checkout at the same moment, and each fetch empties that file.
  REF="refs/quarterdeck/${WT##*/}"
  [ -z "$DBASE" ] || REF=$DHEAD
  if ! { [ -n "$DBASE" ] || guard 180 "${SAFE_GIT[@]}" -C "$SOURCE_REPO_DIR" fetch -q --no-tags --no-write-fetch-head origin "+pull/$num/head:$REF" 2>>"$LOG_FILE"; } \
     || ! worktree_at "$SOURCE_REPO_DIR" "$WT" "$REF"; then
    log "$PROJECT$what: could not check out the pull request's head"; say "quarterdeck: $what: could not check out its head, not reviewed"
    record_run "$PROJECT" surveyor ERROR "could not check out the head of $what"; drop_wt; continue
  fi
  if [ "$(safe_git -C "$WT" rev-parse HEAD)" != "$sha" ]; then
    log "$PROJECT$what: the head moved while the review was starting"; say "quarterdeck: $what: its head moved, not reviewed; run it again"
    record_run "$PROJECT" surveyor ERROR "the head of $what moved; run it again"; drop_wt; continue
  fi
  result=$(claude_run "$WT" "$prompt"); rc=$?
  drop_wt
  if [ $rc = 2 ]; then say "quarterdeck: usage limit reached — stopping, nothing written"; exit 0; fi
  [ $rc = 0 ] && [ -n "$result" ] || { log "$PROJECT$what: run failed"; record_run "$PROJECT" surveyor ERROR "run failed on $what"; continue; }

  findings=$(grep -o 'FINDINGS_JSON: .*' <<<"$result" | tail -1 | sed 's/^FINDINGS_JSON: //')
  jq -e 'type == "array"' <<<"$findings" >/dev/null 2>&1 || findings=""
  verdict=$(grep -Eo 'VERDICT: (CLEAN|FINDINGS[ 0-9]*)' <<<"$result" | tail -1)

  # An unparseable contract is a failed run, not a clean one. This is the line
  # that keeps a confused model from silently approving something.
  if [ "$ADR_ON" = 1 ]; then
    adr=$(adr_line "$result")
    [ -n "$adr" ] && ADR_NOTE=$'\n\nDecisions on record: '"$ADR_SEARCHED"$'. '"${adr#ADR: }"
  fi
  if [ -z "$findings" ] || [ -z "$verdict" ] || { [ "$ADR_ON" = 1 ] && [ -z "$adr" ]; }; then
    log "$PROJECT$what: contract did not parse — see logs/runs/$QUARTERDECK_RUN_ID.json"
    say "quarterdeck: $what — contract did not parse, nothing posted"
    record_run "$PROJECT" surveyor ERROR "unparseable contract on $what"
    continue
  fi

  n=$(jq 'length' <<<"$findings")

  if [ "$APPLY" != 1 ]; then
    say ""
    say "── report only: ${REPO:-$PROJECT}$what — $n finding(s) ──"
    [ "$n" -gt 0 ] && jq -r '.[] | "  [\(.severity)] \(.file):\(.line)\n      \(.title)"' <<<"$findings" >&2
    say "  (re-run with --apply to $([ -n "$DBASE" ] && echo "keep them" || echo post))"
    record_run "$PROJECT" surveyor "DRY-RUN" "$n finding(s) on $what"
    [ -z "$DBASE" ] || continue
    # Never overwrite a real review with a dry one. Guarded: a sweep and a
    # fix's own targeted review are different PRs but the same shared file, so
    # two of these finishing at once must not let one overwrite the other.
    _mark_seen() {
      local t; t=$(mktemp)
      jq --arg k "$key" --argjson n "$n" \
        'if has($k) then . else .[$k] = {verdict:"DRY-RUN", findings:$n, dry:true, at:(now|todate)} end' \
        "$SEEN" > "$t" && mv "$t" "$SEEN"
    }
    with_file_lock "$SEEN" _mark_seen
    continue
  fi

  if [ -n "$DBASE" ]; then
    say "quarterdeck: $what: $n finding(s), kept here; nothing goes to GitHub"
    record_run "$PROJECT" surveyor "$([ "$n" = 0 ] && echo CLEAN || echo FINDINGS)" "$([ "$n" = 0 ] || echo "$n on ")$what"
  elif [ "$n" = 0 ]; then
    gh_post 60 pr comment "$num" -R "$REPO" \
      --body "Quarterdeck reviewed \`${sha:0:8}\` and found nothing worth raising.${ADR_NOTE}" >/dev/null 2>>"$LOG_FILE" \
      && say "quarterdeck: $what clean — comment posted"
    record_run "$PROJECT" surveyor CLEAN "$what"
  else
    body=$(jq -r '"Quarterdeck review — \(length) finding(s).\n\n" + (map("### \(.severity | ascii_upcase) — \(.title)\n`\(.file):\(.line)`\n\n\(.body)") | join("\n\n"))' <<<"$findings")
    body="$body$ADR_NOTE"
    if gh_post 60 pr comment "$num" -R "$REPO" --body "$body" >/dev/null 2>>"$LOG_FILE"; then
      say "quarterdeck: $what — $n finding(s) posted"
      record_run "$PROJECT" surveyor "FINDINGS" "$n on $what"
    else
      log "$PROJECT$what: posting failed"
      record_run "$PROJECT" surveyor ERROR "post failed on $what"
      continue
    fi
  fi

  # What the caulker reads: the same findings, as a file for this exact head (the other review duties write one too).
  mkdir -p "$QUARTERDECK_HOME/state/findings"
  jq -n --arg d surveyor --arg p "$PROJECT" --argjson pr "$([ -n "$DBASE" ] && echo null || echo "$num")" --arg h "$sha" --arg at "$(date -u +%FT%TZ)" --arg v "${verdict#VERDICT: }" --argjson f "$findings" \
    '{duty:$d, project:$p, pr:$pr, head:$h, at:$at, verdict:$v,
      findings: ($f | to_entries | map(.value + {id: ("surveyor-" + ((.key + 1) | tostring)), kind: "code",
                                                  paths: (if (.value.file // "") == "" then [] else [.value.file] end)}))}' \
    > "$QUARTERDECK_HOME/state/findings/$files-surveyor.json" 2>>"$LOG_FILE" || log "$PROJECT$what: could not write the findings file"
  [ -z "$DBASE" ] || continue

  _mark_seen() {
    local t; t=$(mktemp)
    jq --arg k "$key" --arg v "${verdict#VERDICT: }" '.[$k] = {verdict:$v, at:(now|todate)}' "$SEEN" > "$t" && mv "$t" "$SEEN"
  }
  with_file_lock "$SEEN" _mark_seen
done

exit
}
