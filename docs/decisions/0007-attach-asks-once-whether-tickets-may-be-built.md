# 0007. Attach asks once whether tickets may be built

Status: accepted
Date: 2026-12-24
Paths: bin/attach.py, bin/ready.py, bin/dashboard.py, dashboard/index.html
Keywords: cycle, opt in, attach, onboarding, never on by default, caulker

## What was chosen

Full cycles were "never on by default", and nothing in setup said so: a newcomer attached a project, filed a ticket and was refused. Attach now asks one question, "Let Quarterdeck build tickets here? It stops at about $X per ticket.", where X is the cycle limit in force. A yes sets `cycle: true` and turns on every duty a ticket goes through: purser, panel, shipwright and caulker. The caulker was missing before, so one review finding ended the cycle.

- **It is still a choice, not a default.** Only a plain yes counts. Enter, no terminal, or an untouched switch leaves cycles off. `--cycles` is the yes for a script.
- **It is asked only where a build is possible:** a project with a verify command.
- **It gives no new power.** A cycle still works on a branch, stops for a person and never merges, and no schedule starts one.

## Options rejected, and what each costs

- **On by default, with the limit as the guard:** a person who only wanted reviews could spend the limit without ever having agreed to it.
- **Leave it to `qtdeck enable`:** the main path then needs a command the newcomer has to find.

## What is hard to reverse

- Nothing. `qtdeck disable <project> cycle` takes it back.

## What would make this wrong

- People answering yes without reading the amount. Then the question belongs at the first ticket.
