# 0011. A builder may run the project's own checks

Status: accepted
Date: 2026-12-24
Paths: bin/lib.sh, duties/shipwright.sh, duties/caulker.sh, config/quarterdeck.env
Keywords: builder, shipwright, caulker, shell, allowed commands, verify, test, build, timeout

## What was chosen

The builder's prompt told it to run the project's checks, and its list of allowed commands (`npm run`, `npx tsc`, `node`) refused them on every project that does not use Node. In the first nine real tickets of a Python project every build was refused its test command, two to six times each. One stopped to ask for approval that nobody could give, and its finished work ($3.97) was thrown away.

- **The checks are allowed as they are written.** `check_tools` adds the project's own `verify`, `test` and `build` commands, with arguments, to the shipwright's and the caulker's list. Nothing else is added. A command that cannot be written as a rule (a pipe, a bracket, a comma) is left out.
- **The builder is told that nobody answers.** After a refusal it goes on and says so.
- **Failed work is kept.** A build that changed files and then ended without its result line, or ran out of time, leaves its worktree, uncommitted and unchecked.
- **One call may take 30 minutes, not 15.** Running the checks takes time, and a build that finished took 12 minutes without them. The money limits are unchanged.

## Options rejected, and what each costs

- **Allow `python3` and `pytest` for every builder**, as the assayer has: wider than needed, and it does nothing for Go, Rust or Ruby.
- **Leave it to the harness:** it runs the checks after the build, when the only thing left to do with a failure is to refuse the work.

## What is hard to reverse

- Nothing.

## What would make this wrong

- The check runs code the builder has just written. So did `node` and `npm run`, and it runs in the same CLI sandbox: private files unreadable, writes only in the worktree. The harness still runs its own check afterwards, behind the gate on changed files, and only that one counts.
- A check that needs the network or a file outside the worktree fails for the builder too.
