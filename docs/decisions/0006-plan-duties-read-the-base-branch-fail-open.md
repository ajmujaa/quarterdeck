# 0006. Plan and advisory duties read the base branch, and fail open when they cannot

Status: accepted
Date: 2026-12-24
Paths: bin/lib.sh, duties/purser.sh, duties/panel.sh, duties/planner.sh, duties/foreman.sh, duties/harbourmaster.sh, duties/joiner.sh, duties/shipwright.sh, bin/cycle
Keywords: purser, panel, planner, foreman, harbourmaster, base branch, worktree, FETCH_HEAD, fail open, cycle, pinned commit

## What was chosen

The purser, the dev panel, the planner, the foreman and the harbourmaster used to read the owner's live checkout, on whatever branch was open — so a plan or a set of requirements could be written against code the build never sees, since the shipwright already builds from `origin/<default>`. They now read a throwaway worktree of the base branch, made by one shared helper (`base_worktree` in `bin/lib.sh`), the same shape as the surveyor's own fix for the same fault (ADR 0005): a dedicated `refs/quarterdeck/...` ref, never `FETCH_HEAD`, removed afterwards.

- **Fail open, not fail closed.** ADR 0005 made the surveyor refuse to review rather than fall back to the wrong code, because a review gates nothing if it is wrong quietly. These five duties gate nothing either way — they are advisory, and the harness runs the project's own checks before anything merges — so a flaky fetch falls back to the local base branch instead of stopping the run. The surveyor's fail-closed choice stands for the surveyor; it is not extended here.
- **`--target`, `--from` and `--path` keep the live checkout.** When a person points the dev panel, a decision panel or the joiner at specific files or a specific note, that is the subject, not a stand-in for "the code" — reading anything else would be surprising. Each of these says which branch it read.
- **A cycle pins one commit for both its plan and its build.** `bin/cycle` calls `base_worktree` once, after the dev panel's ruling and before the shipwright runs, and records the commit on the cycle (`state/cycles/<id>.json`). The shipwright, given that commit, checks it out directly rather than re-resolving the base branch itself — so the remote moving mid-cycle cannot put the plan and the build on different commits.

## Options rejected, and what each costs

- **Fail closed, like the surveyor:** would turn a routine network hiccup into a stopped plan, backlog or board sync for no safety gained — nothing these duties do merges or publishes on its own.
- **Let the shipwright re-fetch for a pinned cycle:** the ADR this issue follows found the opposite fault once already (#246) — two stages each resolving "the base branch" independently can still land on two different commits.

## What is hard to reverse

- Nothing. Each is one helper and five call sites.

## What would make this wrong

- A checkout whose `origin` is not the project's own repository: `base_worktree` would read someone else's base branch, quietly. The shipwright already needs the same `origin`, so this is an existing assumption, not a new one.
