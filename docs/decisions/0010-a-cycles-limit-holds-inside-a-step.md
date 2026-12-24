# 0010. A cycle's limit holds inside a step, and the reserve follows what steps cost

Status: accepted
Date: 2026-12-24
Paths: bin/cycle, bin/lib.sh, bin/limits.py, bin/dashboard.py, duties/panel.sh, duties/pilot.sh, duties/marshal.sh
Keywords: cycle, limit, ceiling, budget, reserve, per-call, spend, timeout, side by side

## What was chosen

The limit was checked only between steps, with one whole per-call limit ($6) held back each time. A cycle with a $15 limit therefore stopped at about $9 (a real one stopped at $9.12), and a step with several calls could still pass $15.

- **The reserve is what such a call costs.** The dearest of that duty's last 20 calls, never over the per-call limit. Until 5 are on record a first guess is used (`FIRST` in `bin/limits.py`).
- **Every call is held to what is left.** `bin/cycle` gives each step what is left of the limit, and `claude_run` passes that on as the call's own cap. Seats that run side by side share it. Reviewers that run side by side each get a part, by what each usually costs.
- **The message names the limit.** The call, the cycle, the day or the time for one call, each with its setting.
- **The start dialog shows both numbers:** the limit, and from where the cycle can stop.

## Options rejected, and what each costs

- **Only lower the reserve:** more cycles would finish, and more would pass their limit.
- **Hold back the sum of all reviewers' costs before a review round:** five reviewers would need about $14 of a $15 limit, so the round would hardly ever start.

## What is hard to reverse

- Nothing.

## What would make this wrong

- The CLI checks its own cap between model steps, so each running call can pass its part by one step.
- A review round can start with too little for every reviewer. The one that runs out is asked again after the limit is raised, and what it had spent is lost.
- The first guesses for the assayer, marshal, lookout, pilot and caulker are not measured. They stop counting after 5 calls.
