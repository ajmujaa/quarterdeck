# 0006. Planning reads the default branch, and one cycle keeps one commit

Status: accepted
Date: 2026-12-24
Paths: bin/lib.sh, bin/cycle, duties/purser.sh, duties/panel.sh, duties/planner.sh, duties/foreman.sh, duties/harbourmaster.sh, duties/joiner.sh, duties/shipwright.sh
Keywords: purser, panel, planner, foreman, harbourmaster, base branch, worktree, fail open, cycle, pinned commit

## What was chosen

The purser, the dev panel, the planner, the foreman and the harbourmaster read the owner's live checkout, on whatever branch was open, while the shipwright built from `origin/<default>`. A plan could describe code the build never saw. They now read a throwaway worktree of the commit a build would start from.

- **One place decides which commit that is:** `base_commit` in `bin/lib.sh`, which the shipwright uses too. It is the default branch as `origin` has it now, else the last copy of it in this checkout, else the local branch.
- **A cycle picks the commit once, before the purser,** and keeps it in its record as `base_commit`. The plan and the build read it, also when the default branch moves in between or the cycle is resumed later. If that commit is gone, the stage stops.
- **Outside a cycle it fails open.** With no network, planning goes on from the last copy. If there is no default branch to read at all, it reads the checkout and says so. A wrong plan is read by a person before anything is built. The surveyor stays strict (0005): its review is posted.
- **What a person points at is read as it is.** `panel --target`, the other panels and the joiner keep the live checkout, and print which branch that is.

## Options rejected, and what each costs

- **Pin the commit after the panel:** the branch can move while the panel argues, and the build then starts from code the plan never saw.
- **Return the worktree path on standard output:** the caller needs `$( )`, a subshell, so the clean-up on exit never learns what to remove. The first version did this and left a worktree behind on every run.

## What is hard to reverse

- Nothing. Each duty calls one helper.

## What would make this wrong

- A cycle resumed long after it stopped builds on an old commit, and its pull request may conflict. Start a new cycle then.
