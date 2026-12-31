---
name: setup
description: Prepares a project for the Quarterdeck team by writing a short .claude/team.md with what is special here. Use when someone types /team:setup or before the team's first work in a project.
---

# Set up the team in this project

The agents already read `CLAUDE.md`. `.claude/team.md` holds only what is special for the team here, so keep it under 40 lines and repeat nothing.

1. Read `CLAUDE.md`, `README.md`, the package or build file, and the last 20 commit messages.
2. If the project has agents of its own in `.claude/agents/`, stop. Say that it keeps its own agents and does not need this team.
3. If `.claude/team.md` exists, suggest changes to it. Do not replace it.
4. Work out the check commands, the files no agent should touch, other projects that depend on this one, and what a reviewer here should look for. Use only what you can see. Leave out what you do not know.
5. Run each check command once to confirm that it works.
6. Write the file in this shape. The first line under a name is shown on the Quarterdeck screen, so make it a plain sentence. Leave out any agent with nothing special.

```markdown
# Team notes

## Everyone
Run `npm run typecheck` before you report.
- Never edit: `migrations/` that have already run

## Reviewer
Also check that the mobile app still works with this change.
```

7. Show the person the file and tell them to start with `/team:run` and one sentence.
