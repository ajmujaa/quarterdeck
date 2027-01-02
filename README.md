<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="images/logo-dark.png">
    <img src="images/logo.png" width="160" alt="Quarterdeck">
  </picture>
</p>

<h1 align="center">Quarterdeck</h1>

<p align="center">
  <strong>A calm control room for your AI coding agents. Runs on your machine, with no server of its own.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache-2.0 license"></a>
  <img src="https://img.shields.io/badge/macOS-supported-black" alt="macOS">
  <img src="https://img.shields.io/badge/Linux-tested%20in%20CI-orange" alt="Linux, tested in CI">
</p>

<p align="center">
  <img src="images/live.png" width="880" alt="The Live page: four jobs that need you, the agents at work with what each one does, and one finished job ready for review">
  <br>
  <sub>Live, in the new screens. The projects are made up.</sub>
</p>

One dashboard for all your projects. See what every agent works on. A built-in crew takes an issue to a reviewed pull request, and you approve every change with a click.

## Quick start

New here? **[SETUP.md](SETUP.md)** walks you from nothing installed to a reviewed pull request, step by step, with what you should see at each step. The short version:

Pick one:

```bash
brew tap ajmujaa/quarterdeck && brew trust --formula ajmujaa/quarterdeck/qtdeck && brew install qtdeck     # macOS
npm install -g qtdeck                                   # needs Node 20+ and Python 3.10+
git clone https://github.com/ajmujaa/quarterdeck.git && cd quarterdeck && export PATH="$PWD/bin:$PATH"
```

Then:

```bash
qtdeck dashboard      # the first time, a first-run screen lists what this machine has and lacks
```

That is the whole path today: the dashboard opens with a first-run screen that shows the same checks as `qtdeck doctor` (with the exact command to run, and a Copy button, for anything missing) and one button, "Look around in Demo". When you are ready, press **Add a project**, paste a folder path, and it walks you through scan, missing docs, crew and ready. `qtdeck setup` is still there if you prefer the terminal.

`bin/qtdeck attach ~/Projects/my-app` registers a project from the command line too. It names the stack it found (for example React 18 with Vite, tests by Vitest), proposes build and lint commands next to the verify command, and says why each duty is on or off; duties that also fit the stack are listed as "also fit this stack" and stay off until you tick them. **What attach does.** Attaching is onboarding. It surveys the folder from its files alone (layout, entry points, scripts, dependencies worth knowing, which documents exist, size, git), says which documents are missing and offers to draft them (`bin/qtdeck docs my-app`; you read the draft, and only your yes puts it on a new branch), chooses the crew with a reason for each duty, hands the survey to the agents as their stable context so they do not re-read the project every run, and ends with one checklist (`bin/qtdeck ready my-app`) and one next action, such as filing your first ticket. The dry run writes nothing. The [guide](GUIDE.md) has the rest. `bin/qtdeck check` runs every test.

## New in 0.4.0

- **One team for every project.** Nine agents for Claude Code. Add them once, switch them on in each project you want.
- **New screens.** Every project's agents and what each one works on, what needs you, and what finished on each day. Open the dashboard and click **New look** in the menu.
- **Review on one page.** What the job had to do, the project's checks before and after, what the reviewer found, and the diff.
- **The Brain in light and dark.** A pinch or a scroll zooms the picture, a click says what a dot is.

[Everything that changed](https://github.com/ajmujaa/quarterdeck/releases/tag/v0.4.0)

## Why Quarterdeck

- **The model thinks, the harness acts.** No agent holds your GitHub or cloud credentials, and reviewers get read-only tools. Builders can edit files, and run commands in a sandbox, only inside a throwaway copy of your project. A script does the privileged step, only with an explicit `--apply`.
- **What leaves your machine.** The code and text an agent reads goes to Anthropic, through your own `claude` sign-in or key. Reviews, issues and pull requests go to GitHub when you ask for them, and a service you connect is asked for its data. [SECURITY.md](SECURITY.md) has the details.
- **Tested against prompt injection.** 701 real runs with planted instructions on two models: none obeyed. Without the guard, 2 of 400 did. That difference is too small to credit the guard: it shows that these models resist these texts ([report](docs/injection-report-2026-10-17.md)). The protection to count on is that a model has nothing to post, push or merge with.
- **Every pull request reviewed.** The surveyor reviews each new pull request once per commit, on a timer you set, including ones other collaborators open. Drafts, bots and strangers are skipped unless you say otherwise. The model only reads; a script posts the comment; merging stays yours.
- **Decisions the agents follow.** Attach a project with no `docs/decisions` and the logkeeper reads the code and suggests the decisions it already makes. You give the reason, and each record you choose becomes a pull request. Reviewers are shown the records that match what a change touches, and builders are shown the ones that match their ticket.
- **What a change could break.** Reviewers are shown the parts of your project that depend on what a pull request changes. The graph is worked out from your own code each time (`package.json` dependencies, plus an optional `docs/architecture/dependencies.json` for queues and calls a scan cannot see), so there is no file to go stale. `qtdeck graph <project> --check` lists where your declaration and your code disagree. The builder keeps the declaration in step in the same pull request, and is refused when it forgets. The scan reads `package.json` only; other languages go in the declared file.
- **Your limits.** Set the most one call, one cycle and one day of automatic work may spend, in Settings, Spend limits.
- **Calm.** One column of larger text, with one next action. The rest is behind "Show everything".
- **One page to work from.** Work is where you say what you want, answer what is asked and decide on the result. History and Settings sit next to it; every other page is under **More tools**.
- **Yours.** No keystrokes, screen, apps, clipboard or location, ever. A test scans the code for the APIs that would do it.
- **Your plan or your key.** Use your Claude plan, or an API key with spending caps.
- **The whole way in a terminal.** `qtdeck work "add a reset button"` drafts it, shows the limit and starts after your yes; `qtdeck work` shows what needs you, live, over SSH too.
- **Say what you want, with or without GitHub.** `qtdeck ticket new my-app "a page with a counter"` has the planner draft one to five tickets (title, body, acceptance checks) and keeps the draft; `--apply` files them as GitHub issues. A project with no GitHub repo keeps them as local tickets on your computer, and `qtdeck cycle my-app --ticket 1` builds one on a local branch for you to review, with nothing pushed. `qtdeck repo my-app` lists the ways to get a repo: use yours, make one (`qtdeck repo create`, only after you type yes), sign up first, or stay local. The dashboard's Work page takes you from a sentence to a decision: draft, start, answer, review. Its Missions page has the ticket tools too: a New ticket box that shows the draft before anything is filed, the ticket list with a Start a mission button, and, for a project with no repo, the four options as short rows.

The dashboard keeps its place in the address: Back, Forward, reload and links work, and the address holds the page, the project and the open mission.

## What is in it

Work · Crew · Fleet · Connections · add-ons: Brain map, Helm (voice), social feeds

<p align="center">
  <img src="images/brain.png" width="720" alt="The Brain page: a head made of dots, with the projects, the shared team, the agents at work and the memory placed inside it">
  <br>
  <sub>The Brain, an add-on you switch on in Settings: your projects, agents and connected services on one map. The projects are made up.</sub>
</p>

Home has a **Running now** strip: every session and duty working across your projects, one line each, with how long and whether it waits for you. Each project's page has a **Live work** card with its worktrees, pull requests and who is working in each. Sessions come from a hook you install once: Settings in the new screens shows the command to copy. Without it the strip says so and still shows duties. On the Crew page the agents a project uses come first and the rest are folded into an **Available (N)** list with an Enable button.

Guardrails, the rules every agent is given for a project, are editable on the project page and with `qtdeck guardrail <project> list|add|remove|move`. Three are locked and cannot be removed: never merge, never push to the default branch, never touch secrets.

## One team for every project

Quarterdeck comes with nine agents as a Claude Code plugin: Router, Designer, Builder, Tester, Reviewer, Screen reviewer, Fixer, Security and Infrastructure. In a project's folder:

```bash
claude plugin marketplace add ajmujaa/quarterdeck      # once on this computer
claude plugin install team@quarterdeck --scope local
```

Then, in Claude Code, `/team:run` followed by one sentence starts a piece of work, and `/team:setup` writes the project's own rules to `.claude/team.md`. The agents work on a branch, and merge only if you ask. A project that has agents of its own keeps using those.

The team works in your own Claude Code window. The crew (purser, shipwright, surveyor and the others) does the jobs you start from the dashboard.

The new screens (**New look** in the menu, `/app` on the dashboard's address) show every project's agents and what each one works on, what needs you, and what finished on each day. A finished job is reviewed and merged there, and Settings holds the spending limits. Light and dark follow your computer.

<p align="center">
  <img src="images/project.png" width="720" alt="One project: four jobs that need you, then the team with what each agent works on or did last, and what the team knows about the project">
  <br>
  <sub>One project and its team. The project is made up.</sub>
</p>

## Status

Early. Built and used daily on macOS. The Linux sandbox is run in CI only. Read [SECURITY.md](SECURITY.md) before you trust it with anything you care about.

[Setup](SETUP.md) · [Guide](GUIDE.md) · [Security](SECURITY.md) · [Threat model](THREAT-MODEL.md) · [Apache-2.0](LICENSE) · [Licensing](LICENSING.md)
