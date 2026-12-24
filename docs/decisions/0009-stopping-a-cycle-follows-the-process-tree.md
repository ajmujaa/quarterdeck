# 0009. Stopping a cycle follows the process tree, and a cut-off call is booked at an estimate

Status: accepted
Date: 2026-12-24
Paths: bin/cycle, bin/stoptree.py, bin/lib.sh, bin/dashboard.py, dashboard/index.html
Keywords: cycle, stop, continue, resume, process group, orphan, worktree, lock, spend, timeout

## What was chosen

`qtdeck cycle --stop <id>` ends a running cycle. The Stop button calls the same command, so there is one way to stop.

- **It follows parent to child.** The children are frozen, so none can start another, and then all are asked to end. That runs each duty's own clean-up of its worktree and lock. What is left after 10 seconds is killed.
- **The record says "stopped".** The stage that was cut off is marked, and `--resume` (the Continue button) starts with it.
- **A cut-off call is booked at an estimate.** A model call that is stopped, or runs out of time, never says what it cost, and on the plan it was booked at $0. It is now booked at the most expensive of that duty's last 20 calls, or at the per-call limit while there are fewer than 5, and marked `cost_known: false`. A call paid by the API key was already booked at its full limit; that stays.

## Options rejected, and what each costs

- **Signal the process group:** a cycle started from a script shares its group with that script, so stopping the cycle would end the caller too. Checks run in groups of their own and would be missed.
- **Book the full per-call limit on the plan too:** stopping a planning step after ten seconds would count as $6.
- **Keep $0:** the daily limit would not see work that was cut off.

## What is hard to reverse

- Nothing. Spend already booked stays as it is.

## What would make this wrong

- A program that detaches from its parent (`setsid`, then its parent ends) before the stop is not found. The app that the lookout and the pilot start is ended by their own clean-up.
