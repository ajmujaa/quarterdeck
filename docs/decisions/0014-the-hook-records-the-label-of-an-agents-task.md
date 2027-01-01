# 0014. The hook records the short label of an agent's task

Status: accepted
Date: 2026-12-31
Paths: bin/fleet-hook.sh, bin/fleetview.py
Keywords: hook, privacy, task label, live, agent_task

## What was chosen

When a Claude Code session starts an agent, it gives the task a label of a few words ("Review the sign-in change"). The hook now records that label, cut at 80 characters, with the agent's name. Without it the owner sees that a Reviewer is running, but not on what.

- It reads two fields of that one tool call, the label and the agent's type. The agent's prompt, its reply, every other tool and every file name stay unread.
- Common credential shapes are hidden before the label is written, and it is scanned again when it is read.
- Nothing changes for an existing install until the owner runs the install command again. The page says so and shows the command.
- A background agent now counts as working until its own stop arrives, for three hours at most. Before, the end of the session's turn marked it finished while it still ran. In the owner's records, 833 of 1,081 agents outlived their turn, 5 never reported an end, and 32 ran for more than half an hour.

## Options rejected, and what each costs

- **Names and times only, as before:** the safest, and the live page cannot answer "what is it doing?".
- **Read the task from the session's transcript:** needs no hook change, but opens a file that holds every prompt and reply.

## What is hard to reverse

- Labels already written stay in state/fleet-events until the file is trimmed or deleted.

## What would make this wrong

- Labels that turn out to carry private detail. The team's own instructions ask for plain words with none.
