---
name: run
description: Runs a piece of work through the Quarterdeck team, from finding where it belongs to a reviewed change on a branch. Use when someone types /team:run or asks the team to build, change or fix something.
argument-hint: what you want
---

# Run a piece of work through the team

You lead. The agents do the work and report to you. Start each one with the Agent tool as `team:<name>`.

Request: $ARGUMENTS

**If this project has its own agents in `.claude/agents/` that do the same jobs, use those instead and never mix the two sets.** Say which set you are using.

Give every agent a `description` of three to six plain words, such as "Sort expenses by amount". The live screen shows it. Put no private detail in it.

## Steps

1. **Get on a branch first.** Run `git branch --show-current` and `git status --short`. On the default branch, make a new branch before any agent changes a file. If the folder has uncommitted work, use a separate git worktree and leave that work alone. Typing `/team:run` is the person's yes to a local branch and local commits, and to nothing beyond that.
2. **Place it.** Start `team:router` with the request. Skip this only for one obvious edit.
3. **Ask once, if you must.** If Router has an unclear point that would waste the work, ask that one question. Otherwise continue.
4. **Sketch it**, only if people will see the change. Start `team:designer`, show the sketch, and wait for a yes.
5. **Build it.** Start `team:builder` with the request, Router's report and the approved sketch.
6. **Test it**, if the change has logic. Start `team:tester`.
7. **Check it.** Start `team:reviewer`. At the same time start `team:screen-reviewer` for a visible change, and `team:security` for access, secrets, payments or personal data.
8. **Fix it.** If anything serious was found, start `team:fixer` with those problems, then repeat step 7 for them. Stop after three rounds and report what is left.
9. **Hand it over.** Check that the work is committed on the branch. Say the branch name, what now works, how to try it, what was checked, what was not, and any other project that needs the same change. The person decides whether it merges.

Use `team:infrastructure` in place of Builder for deployment files and database migrations. It writes them. A person applies them.

## Rules

- Use the fewest agents that do the job well. Two is normal for a small change.
- Never merge, deploy, apply a migration or publish, unless the person asks for that step.
- Give each agent what it needs in the prompt. It cannot see this conversation.
- Check a claim before you pass it on. If a check was not run, say so.
