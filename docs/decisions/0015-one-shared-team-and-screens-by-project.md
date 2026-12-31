# 0015. One shared team of nine agents, and new screens built around projects

Status: accepted
Date: 2026-12-31
Paths: team/, .claude-plugin/, bin/team.py, dashboard/app.html, bin/dashboard.py
Keywords: team, plugin, agents, live, map, project page, /app, team.md, links

## What was chosen

**The team is a Claude Code plugin** with nine plain-named agents: Router, Designer, Builder, Tester, Reviewer, Screen reviewer, Fixer, Security and Infrastructure. The same files serve every project. What is special in one project goes in that project's `CLAUDE.md`, which agents already read, and an optional short `.claude/team.md`.

- A project with agents of its own shows and uses those, never both sets. Two reviewers with different instructions would leave Claude to pick one.
- Router, Designer and Infrastructure have no shell, and Router, Reviewer and Security have no edit tools. Reviewer, Screen reviewer and Security do have a shell, so for them "never edits" is an instruction and not a lock.
- `/team:run` leads the work in the owner's own session. The owner decides whether anything merges.

**The new screens live at `/app`**, beside the old dashboard: Live, Map, History, a page per project, New work and Shared team. They read records that exist already, through one address, `GET /api/team`. The old dashboard is unchanged and nothing is deleted.

**Links between projects** are suggested when one project's notes name another, with the line quoted. The owner says yes or no, and that answer is the only thing stored (`config/links.json`).

## Options rejected, and what each costs

- **Restyle the old page in place:** 5,800 lines with about 20 pages. The confusion is in the structure, not the colours.
- **Copy the agents into each project:** simple, but every improvement has to be copied again to each one.
- **Claude Code's own agent view:** a good list of background sessions. It gives an agent inside a session no row of its own, and on the day this was decided it missed a session that had been open for four days.
- **A drawn timeline of labelled bars for History:** with 70 short runs in a day the bars were too thin to read. A strip per project and a list replaced it.

## What is hard to reverse

- The plugin's name, `team`, is part of every agent's name in the records (`team:reviewer`).

## What would make this wrong

- The owner opens `/app` on fewer than three days in its first full week. Then the team is worth keeping and the screens are not.
