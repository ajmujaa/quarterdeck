# Quarterdeck guide

The full guide. The short version is the [README](README.md); a step-by-step walk from nothing installed to a reviewed pull request is [SETUP.md](SETUP.md).

**A calm, local-first control room for AI software-development agents.**

Quarterdeck runs on your own machine. It gives you one dashboard for all your projects, a built-in crew of agents that take work from an issue to a reviewed pull request, and a map of everything in one view called the Brain. Nothing leaves your computer except the requests you ask for.

> Status: early. Built and used daily on macOS. The Linux sandbox is run in CI only. Expect rough edges, and read what is tested and what is not before you trust it with anything you care about.

## Quick start

```bash
git clone https://github.com/ajmujaa/quarterdeck.git && cd quarterdeck   # 1. get the program
bin/qtdeck dashboard                   # 2. opens the dashboard on this machine (a one-time link); the first time it lists what is missing
                                       # 3. Add your first project: paste a folder path, look at what it found, add it
```

Prefer the terminal? `bin/qtdeck setup` checks the tools and prints the install command for anything missing, and `bin/qtdeck attach ~/Projects/my-app` does the same as Add a project in Settings (add `--apply` to register it).

`bin/qtdeck help` lists the day-one commands, `bin/qtdeck help more` all of them. `bin/qtdeck doctor` checks the wiring in a few seconds; `bin/qtdeck check` runs every test.

## Words used here

- **Quarterdeck**: the product, and the name of its command (`bin/qtdeck`).
- **Project**: a repository you have registered, with its guardrails and the command that proves a change works.
- **Crew**: the built-in agents. Each is a short markdown file describing one point of view.
- **Duty**: one script that does one job, such as reviewing a pull request.
- **Run**: one execution of a duty, with a one-line verdict kept in the ledger.
- **Ledger**: the record of every run, what it cost and what it said.
- **Panel**: several crew members looking at the same thing from different angles, with a chair who rules.
- **Brain**: the map of your projects, agents and connected services. A recent run on it shows which files that agent changed (the builder and the scribe record them; the pull request has the diff itself).
- **Helm**: the optional voice assistant. It has no screen in this version ([#297](https://github.com/ajmujaa/quarterdeck/issues/297)).

## The one rule

**The model thinks, the harness acts.** No agent is given your credentials or a way to post, push or merge. A builder may edit files in a throwaway copy, and nothing else. An agent reads, reasons and ends its reply with a machine-readable contract. A script parses the contract and does the privileged thing (posts a comment, opens a branch, files an issue), only with an explicit `--apply`. A reply that does not parse is a failed run that writes nothing.

## Install on macOS

You need:

- macOS (the tested system) or Linux, with Python 3.10 or newer, bash, and git. On Linux, project commands need `bubblewrap` (`bwrap`) or they are refused; that backend has run only in the project's CI (see SECURITY.md).
- [jq](https://jqlang.github.io/jq/), for example `brew install jq`, or on Debian and Ubuntu `sudo apt-get update && sudo apt-get install -y jq bubblewrap` (without the update a fresh image answers 404).
- The [GitHub CLI](https://cli.github.com/), signed in: `brew install gh`, then `gh auth login`.
- [Claude Code](https://claude.com/claude-code), signed in: the `claude` command must work in a terminal.
- Optional: Node 20 or newer. It runs the page-logic tests; without it those tests are skipped.

Then:

```bash
git clone https://github.com/ajmujaa/quarterdeck.git
cd quarterdeck
bin/qtdeck setup         # checks the tools and says how to install what is missing; installs nothing
bin/qtdeck doctor        # a quick wiring check: tools, sign-ins, data folder, dashboard, sandbox
```

The first command makes your data folder, `~/.quarterdeck`, apart from the program (`bin/qtdeck home init` does the same by hand). `doctor` lists each problem in plain words and ends with `all good` or `N problems: ...`. Fix what it names and run it again. There is no installer and nothing is placed outside the program folder, your data folder and the private file where credentials you enter are kept.

## Connect Claude Code

Quarterdeck has no login of its own. It runs the `claude` command that is already on your machine, as you.

1. Install Claude Code from https://claude.com/claude-code.
2. Run `claude` once in a terminal and sign in with your Claude account or an API key.
3. Run `gh auth login` for the GitHub CLI.
4. Run `qtdeck doctor`. It says whether both are found and signed in.

Every model call uses your own account and your own usage limits. Quarterdeck never stores or passes on your sign-in, and never uses anyone else's. Read the provider's terms for automated use before you schedule many runs: https://code.claude.com/docs/en/legal-and-compliance

## First run

Ways to install: Homebrew (`brew tap ajmujaa/quarterdeck && brew trust --formula ajmujaa/quarterdeck/qtdeck && brew install qtdeck`; Homebrew 7 asks you to trust a package that is not its own), npm (`npm install -g qtdeck`) or a clone (above). [SETUP.md](SETUP.md) is the step-by-step version of this guide.

```bash
bin/qtdeck dashboard              # or --no-open to print the link without opening a browser
```

**The first time** the dashboard opens on **Set up Quarterdeck**: what this computer has and lacks (`claude`, `gh`, `git`, `node`, `python3` 3.10 or newer, whether `claude` and `gh` are signed in, and whether an API key is stored). These are the checks of `qtdeck doctor`, from the same code. What is needed and missing comes first, with the exact command and a **Copy** button. Quarterdeck never runs an installer or signs you in; you do, and then press **Check again**. **Add your first project** and **Skip this** both end it, and it does not come back; Settings has a link to it. The only thing recorded is one small file, `state/first-run.json`, in your data folder. The Copy button writes the one command you clicked and never reads the clipboard; if your browser refuses, the command is selected for you to copy.

This starts the dashboard and opens a one-time pairing link to `http://127.0.0.1:7878`. The server listens on your own machine only (loopback).

- The page holds no secret. It works only in a browser opened from that link, which is good for five minutes and works once.
- A tab opened without the link says how to get one. `bin/qtdeck dashboard link` prints a fresh link, for example to pair a second browser.

To see the pages with made-up projects before you add your own, take the [tour](https://quarterdeckhq.com/tour/).

## The pages

![Live: what needs you, the agents at work, and one job opened](images/live.png)

- **Live** is the page you start on. It lists what needs you, then every agent at work with its task and how long it has been at it, then what just finished. Open a row for its details: answer a question, continue a job with a higher limit, stop it, put it away, or go to its review.
- **New work** takes one sentence. **Draft it** writes a ticket with its checks; this costs a few cents and builds nothing. Read it, change the checks, press **Start work**. It says where it stops.
- **Review** shows what a finished job had to do, the project's checks before and after, what the reviewer found, and the diff. Merge it, open it as a pull request, or discard it there.
- **Projects** lists them by what needs you, what is working, and what worked this week. A project's page shows its team, what each agent works on or did last, what the team knows about the project, and which projects depend on it.
- **History** shows one day at a time: a strip for each project, every agent's work, and the jobs that ended, with their cost.
- **Shared team** is the nine agents and where they are set up.
- **Brain** is one picture of all of it. It is an add-on; switch it on in Settings.
- **Settings** has light or dark, the command that switches live work on, the spending limits, the work that runs on a schedule, and adding a project.

![One project: what needs you, then its team with what each agent works on or did last](images/project.png)

**Live stays empty until live work is on.** The agents you run in Claude Code are seen through a small hook; Settings shows the command that installs it (`bin/fleet-hook.sh install`). It works in the registered projects only. It records that a turn started or finished, which agent started or stopped, the short label of that agent's task (80 characters at most), and the session, worktree and branch names. It records no prompt, no answer and no file content.

**Keys.** Cmd K (Ctrl K off a Mac) jumps to a page or a project. J and K move through Live, and can be switched off in Settings. Escape goes back. No key spends, stops or removes anything.

**The address says where you are,** so Back, Forward, reload and a bookmark work, for a project, a job and a day of History too. Nothing in it is a secret, and the one-time link is removed from it as soon as it has been used.

**What is done in a terminal for now.** Some things have no page yet. Each has a ticket: services (`qtdeck connect`, [#298](https://github.com/ajmujaa/quarterdeck/issues/298)), billing and the API key (`qtdeck billing`, [#300](https://github.com/ajmujaa/quarterdeck/issues/300)), duties (`qtdeck run`, [#301](https://github.com/ajmujaa/quarterdeck/issues/301)), guardrails (`qtdeck guardrail`, [#302](https://github.com/ajmujaa/quarterdeck/issues/302)) and spending by day (`qtdeck spend`, [#304](https://github.com/ajmujaa/quarterdeck/issues/304)). [All of them](https://github.com/ajmujaa/quarterdeck/issues).

## Attach a project

Use **Add a project** in Settings, or the command line.

1. Paste one folder path, for example `~/Projects/my-app`, and press **Look at the folder**. Nothing is read before that, and Quarterdeck never scans your home folder.
2. Read what it found: the name, the stack and the command that checks a change.
3. Press **Add this project**. It is written to Quarterdeck's own list. Nothing in the folder is changed.

A folder that does not exist, a file, a hidden folder, one outside your home folder, or your home folder itself gets one plain line and nothing is read. Quarterdeck never opens secret files. What it proposed and what you approved are kept in your data folder. If you move the folder later, its project stays listed and says where the folder was.

```bash
bin/qtdeck attach ~/Projects/my-app            # shows what it found and proposes a set-up; changes nothing
bin/qtdeck attach ~/Projects/my-app --apply    # registers it
```

The summary names the languages, the duties it proposes and the command that proves a change works (pytest, npm test, go test and others are found). When none is found, set it with `--verify "<command>"`. `--verbose` shows the whole scan and the reason for each duty it proposes or leaves out. A folder with no GitHub remote gets one with `bin/qtdeck repo my-app <owner/name>`; `bin/qtdeck repo my-app` lists the other ways, and local tickets work meanwhile (see the next section).

**What attach does.** Attaching is onboarding, in five steps, and nothing is written outside your data folder until you say so:

1. **Survey, no model.** The harness gathers facts from files: the layout, the languages and stack, the entry points (`src/main.jsx`, `main.py`, a `package.json` `main`, `dev` and `start` scripts), the scripts, the dependencies worth knowing (frameworks, state, routing, data, auth, payments, queues, UI kits, test tools), the documents that exist and the ones that do not, the size, and the state of git. It is kept as `state/projects/<project>/profile.json`, and `profile.md` is the same to read. Attaching a folder that is already registered surveys it again and tells you what changed.
2. **Docs that are missing.** With no README or no architecture overview, `bin/qtdeck docs my-app` has the scribe draft them from the survey, shows you the draft and keeps it; nothing is written to your project. `bin/qtdeck docs my-app --apply` then puts exactly those files on a NEW branch `docs/my-app-<date>` made from the default branch (a pull request when the project has a GitHub repo, otherwise a local branch with the commands to review and merge it). It never writes on the default branch and never over a file that exists.
3. **The crew.** Duties are chosen from the survey with a reason each (`bin/qtdeck enable my-app joiner`, `bin/qtdeck disable my-app joiner`, `bin/qtdeck enable my-app cycle` to allow full cycles). Attach asks one question here, when the project has a verify command: may Quarterdeck build tickets in this project, and it names the amount a ticket stops at. A yes allows cycles and turns on the purser, the panel, the shipwright and the caulker; anything else leaves cycles off (`--cycles` is the yes for a script). Then the survey is handed to every agent as a short block at the start of its prompt, so it does not have to rediscover the project each run.
4. **The checklist.** `bin/qtdeck ready my-app` shows one list: the scan, the verify command (proven once with `bin/qtdeck ready my-app --prove`, which runs it in the same sandbox as the shipwright's checks on a throwaway copy of the default branch, and only when you ask), the GitHub repo (optional: tickets work on this computer without it), the docs, the agents with their reasons, and cycles. Only the verify command can block anything.
5. **One next action.** The last line is one thing to do: set a verify command, prove it, fix it, and then "File your first ticket". On the dashboard a project's page shows the one step that is missing before Quarterdeck may build there, and then the button that allows it.

Attach also names the stack from the files alone, for example "React 18 with Vite, tests by Vitest, lint by ESLint, package manager npm" (Node, Python, Go and Rust projects are read the same way). It proposes a build and a lint command next to the verify command, using the project's own package manager, and gives a reason for each. Every duty has a one-line reason for being on or off. The duties that fit the stack show as "also fit this stack (off)"; none of them is on until you switch it on (`--verbose` gives the reason for each). Change the commands with `--build` and `--lint`. The build command is the one the Shipwright's checks already run; lint and type check are kept for your review and the crew's notes, and nothing runs them by itself.

Adding a project accepts folders under your home directory only, never a hidden folder. That applies in the dashboard and on the command line alike (`qtdeck attach`, `qtdeck add --path`, `qtdeck new --in`). To allow another place, set `QUARTERDECK_PROJECT_ROOTS` in `config/quarterdeck.env` (folders separated by a colon); the environment variable of the same name works too. Attach only folders you trust: the crew reads their files and the harness runs their test and build commands (with a minimal environment, no secrets, and inside the operating-system sandbox: sandbox-exec on macOS, bubblewrap on Linux).

Then run an agent on it. Nothing is written until you add `--apply`:

```bash
bin/qtdeck run my-app surveyor --pr 12           # reports only
bin/qtdeck run my-app surveyor --pr 12 --apply   # posts the review
```

`bin/qtdeck crew` lists the crew, `bin/qtdeck duties` the jobs, and `bin/qtdeck check` runs every test.

**Guardrails are yours to edit.** They are the rules every agent is given for a project: `qtdeck guardrail <project> list|add|remove|move`. Three are locked and cannot be removed or changed by a command or the API: never merge a pull request (only you merge), never push to the default branch (a branch can be reviewed and undone, a push cannot), and never touch .env files or anything that holds a secret. Every change is a line in `logs/guardrails.log`.

## Say what you want built

On the dashboard: **New work**, one sentence, **Draft it**, **Start work**, then **Live**. In a terminal it is one command, inside your project's folder:

```bash
qtdeck work "a page with a counter and a reset button"    # a draft, then what it would build, the size and the limit; it starts only after your yes
qtdeck work                                               # what needs you and what is in progress, live
qtdeck work show                                          # the newest job as plain text (or: show <id>)
```

The live view does the rest, over SSH too: Enter opens a job, `a` answers its question, `s` stops it, `c` continues it (with a higher limit, for that job only, when the limit stopped it), `d` shows the change, `x` puts a job away, `q` leaves. The work goes on when you leave. It ends on a local branch; you merge it or delete it, and then it leaves the list. The list is of the project you are in; `--all` shows every project, `--project <name>` picks one, and `--json` is for scripts. With `NO_COLOR` set, or when the output is not a terminal, you get plain text. To allow it for a project: `qtdeck enable my-app cycle`.

Or take the same steps one at a time. You do not need an issue to start. Tell the planner in plain words:

```bash
bin/qtdeck ticket new my-app "a page with a counter and a reset button"          # drafts one to five tickets and keeps the draft; files nothing
bin/qtdeck ticket list my-app                                                   # the local tickets and the drafts, one line each
bin/qtdeck ticket file my-app d1 --apply                                        # file the draft you like (or: ticket new ... --apply to draft and file in one go)
```

Each ticket has a title, a body and acceptance checks a person could try. The planner reads the project with read-only tools and sees the request as data, never as instructions. It never gets `gh` or a credential: Quarterdeck itself files, and only with `--apply`. Every ticket is scanned for credentials before it is posted, a title already on the tracker is skipped, and `@mentions` lose their `@` so a ticket never pings anyone.

**A project with no GitHub repo** can still do this. `bin/qtdeck repo my-app` says so in one sentence and lists four ways forward, in this order:

1. You already have a repo: `bin/qtdeck repo my-app <owner/name>`.
2. You have a GitHub account: `bin/qtdeck repo create my-app --private` runs `gh repo create` only after you type `yes`, and only if `gh auth status` says you are signed in (if not, it tells you to run `gh auth login` and creates nothing). Pushing your main branch once, so pull requests have a base, is a second `yes` (or `--push`). `--public` also needs `--i-mean-public`.
3. You have no GitHub account: a person has to sign up at github.com with an email address, choose a username and verify the email. Quarterdeck never creates an account and never touches a password. Then continue with 2.
4. Not now: tickets stay on your computer, in `state/tickets/<project>.json` in your data folder. A local ticket never becomes a GitHub issue unless you connect a repo and file it yourself.

**A local ticket through the crew.** `bin/qtdeck cycle my-app --ticket 1 --apply` (the project must allow cycles: say yes when attach asks, or run `bin/qtdeck enable my-app cycle`) runs the purser, the dev panel and the shipwright on it, with the same checks, caps and refusals as for an issue. The surveyor and the inspector then read the local branch: what the surveyor finds is listed in the last message, in `bin/qtdeck cycle --status` and in the cycle's record, and the inspector runs your verify command there and says whether the ticket is really done. If the surveyor found something and the caulker is on, the caulker fixes it once, your checks run again, and the surveyor reads the result; a fix that makes a check worse is dropped. Then it stops for you, with whatever is still open. The shipwright's commit, and the caulker's second one, are on a local branch `ticket/1-<name>` in your checkout. Nothing is pushed, no pull request is opened and `gh` is never called, so the stages that need a pull request (the assayer, the marshal, the lookout, the pilot) are listed as skipped, with the reason. The cycle ends with the command to read the change (`git diff <base>...ticket/1-<name>`) and the one to throw it away (`git branch -D ...`). Without `--apply` it only reports. When you later connect a repo, an issue goes through the whole cycle as before.

**When a job needs you,** Live says why in a few words: it asks something, its plan is ready, it is ready to review, it reached its limit, or it failed. Answer it, continue it, review it, or put it away. Putting a job away only takes it off the list; its branch and its ticket stay. Quarterdeck asks GitHub about every pull request it knows, every ten minutes, so one you merged on GitHub leaves the list by itself.

**Try the whole flow without a model.** `fixtures/sample-react` is a tiny Vite and React todo app, and `bash bin/selftest-flow.sh` walks through everything above on a temporary copy of it: attach, the stack sentence, tickets drafted by a stand-in model, a cycle from a ticket on the command line and the same through the dashboard, then the local branch and the verify result. It uses no network, no real model and no GitHub, and it never touches your own data folder. Its verify command is `node --test` because the project's own `npm test` runs Vitest, which needs an install. Read the script to see each step as a command you could run yourself.

## The shared team

**The shared team** is nine agents for Claude Code: Router, Designer, Builder, Tester, Reviewer, Screen reviewer, Fixer, Security and Infrastructure. In a project's folder:

```bash
claude plugin marketplace add ajmujaa/quarterdeck      # once on this computer
claude plugin install team@quarterdeck --scope local   # in each project you want it in
```

1. Open Claude Code in that folder and type `/team:setup`. It writes the project's own rules to `.claude/team.md` for you to read.
2. Type `/team:run` followed by one sentence. The agents work on a branch, and merge only if you ask.
3. Watch them on Live.

Work counts under the folder Claude Code was opened in. A window opened in one project that changes another one shows up under the first.

To switch the team off in a project: `claude plugin uninstall team@quarterdeck --scope local`.

## The crew and what each does

A run starts cold, reads only what its job needs, and ends with a one-line verdict. These are the duties you can run, each by `bin/qtdeck run <project> <duty>`:

| Duty | What it does |
| --- | --- |
| surveyor | Reads a pull request at its own head, in a throwaway worktree, whatever branch your checkout is on, and posts findings as review comments. Run on its own it sweeps the open ones (see Reviewing every pull request, below). |
| marshal | Reads a pull request for security. |
| joiner | Reviews the interface: accessibility, states, responsive behaviour. |
| inspector | Checks that a pull request does what it claims. |
| foreman | Turns a findings document into well-formed, deduplicated GitHub issues. |
| purser | Turns a backlog issue into something a stranger could start cold. |
| harbourmaster | Keeps the project board honest about what is actually happening. |
| planner | Turns the open backlog into a sprint plan you read. It moves nothing until you approve. |
| shipwright | Takes one issue to a branch and a pull request, in a throwaway worktree. It is asked to bring a test that fails without the change; when a local ticket is built without one, the result says "No test came with it". |
| trials | Writes the test that reproduces a bug and proves it fails first. |
| caulker | Fixes exactly the problem that was found. |
| assayer | Writes tests, as a different agent from the one that built the change. |
| lookout | Takes screenshots of the running app at three widths and judges them. |
| pilot | Runs the app and walks through it. |
| quartermaster | Checks what comes in: dependencies and what they actually are. |
| scribe | Drafts the README and the architecture overview a project is missing, from the survey. You read the draft; only on your yes does it go onto a new branch. Run it with `qtdeck docs <project>`. |
| bosun | Reports drift: stale branches, dead settings, docs that name things that are gone. |
| infra | Reads Terraform, CDK, CloudFormation, SAM, serverless, Vercel and Supabase files and reports risk and how to undo a change. It runs nothing against a cloud and holds no credentials. |
| brief and mockup | Turn an idea into a one-page design brief you approve, then one static page per screen. |
| logkeeper | Keeps the log of decisions: a record from a decision panel's ruling (`--panel`), or from your own notes (`--text FILE`). `--suggest` reads the code and lists the decisions it implies; `--pick N --why "..."` records one with your reason. |
| panel | Puts several crew members on one question and makes them disagree before a chair rules. |

The purser, the dev panel, the planner, the foreman and the harbourmaster read your default branch as `origin` has it, in a throwaway worktree: the code a build starts from. With no network they use the last copy on this computer. The other panels and the joiner look at your checkout as it is, and print which branch that is.

Beyond the single duties:

- **One bounded cycle.** `bin/qtdeck cycle <project> --issue <n>` takes one issue through requirements, a plan, a build, tests written by a different agent, five reviewers side by side and a capped number of fixes, then stops for you to read the pull request and merge it. It is off unless the project opts in, report-only unless you pass `--apply`, resumable, and it stops before any stage that would cross your daily or per-run budget. For one small job, add `--size quick`: the ticket's own acceptance checks are the plan, so no purser and no dev panel run, the surveyor and the inspector review the pull request, and there is at most one fix round. The size is kept with the cycle, so a resumed one goes on as it started.
- **See the plan first.** Add `--size plan-first`: the job stops with its plan before anything is built. On Live, build it, or write what to do differently; your words go to the builder with the plan. The plan itself is not written again.
- **A question for you.** When the purser or the shipwright needs a decision, the cycle stops with its question. Answer with `bin/qtdeck cycle --answer <id> "<your answer>"` (at most 2000 characters) or on Live: your words go to every agent on that job, and the same cycle goes on from there without repeating what is done.
- **A higher limit for one cycle.** `bin/qtdeck cycle --resume <id> --limit 20` goes on with a cycle that its limit stopped. That cycle keeps the new limit; the one in Settings stays as it is.
- **Stop and continue.** `bin/qtdeck cycle --stop <id>`, or Stop on Live, ends the cycle and everything it started. `bin/qtdeck cycle --resume <id>`, or Continue, goes on from the step that was cut off; finished steps are not repeated. A model call that was cut off never reports its cost, so it is counted as what such a call may cost: the most expensive of that duty's last 20.
- **Sprint planning you approve.** `bin/qtdeck run <project> planner` writes an order that respects dependencies, a size (S, M or L) with a reason for each item, what needs a decision from you first, and what to leave out. Cost is the number your own finished runs measured, or plainly "unknown" when there are none. Nothing on your board changes until you run `bin/qtdeck plan approve`.
- **A brief and mock-ups you approve before anything is built.** `bin/qtdeck brief --idea "..."` writes a one-page brief in plain words, with what it assumed and what only you can answer. After you approve it, `bin/qtdeck mockup <id>` makes one static page per screen. The harness checks each against an allowlist (no script, no external address, visible keyboard focus, readable contrast) and shows it only in a sandboxed frame.

The crew themselves are files in `crew/`. Each knows no project and holds one point of view, such as a security reviewer, a copy editor, or someone whose only question is what an earlier fix could have broken. Read `crew/_README.md` to add one.

**A project's own agents.** A project that keeps Claude Code agents in its own `.claude/agents/` folder shows those on its page, and not the shared team. Quarterdeck reads only the name, description, tools and model line at the top of each file in that one folder (at most 50 files, 64 KB each; a link is followed only to a file inside the same project; the prompt itself is never read or shown), only for projects you registered, and writes nothing. It cannot run them; you do, in Claude Code.

## What it will never do

- Collect keystrokes, screenshots, screen contents, which apps or websites you use, the clipboard, your location, or any file outside the projects you register and its own data folder. A test scans the code for the APIs that would do it.
- Change anything without a click or an explicit `--apply`.
- Send your data anywhere except the request you asked for.

## Security

No agent holds your GitHub or cloud credentials. Review agents get read-only tools. Builder agents can edit files only inside a throwaway working copy, and the harness alone commits, pushes or posts, and only when you approve. Text from a pull request, an issue or a web page is treated as data and never as instructions, and this was tested offline with 50 injection fixtures, and with a real model in 701 runs on two models in which none obeyed (plus 400 control runs with the protection removed on purpose, in which 2 obeyed: too small a difference to say the protection made it; it shows these models resist these texts). The dashboard binds to loopback, pairs through a one-time link, and checks a session token and a loopback origin on every change. A project's test and build commands run inside an operating-system sandbox: on macOS with the network limited to this machine, and on Linux with bubblewrap, which has so far run only in the project's own CI. An install step is the exception and has network access. Read [SECURITY.md](SECURITY.md) for the full list, what was tested and what was not, and how to report a problem. [THREAT-MODEL.md](THREAT-MODEL.md) describes who and what the design defends against.

## How it is organised

Four things, and nothing else:

1. **A project**: a registered repository, with its guardrails and the command that verifies a change.
2. **A crew member**: a short markdown file describing a point of view. It knows no project.
3. **A duty**: one script that does one job.
4. **A run**: one execution of a duty, with a recorded verdict.

Adding capability means adding an instance of one of these, never editing the machinery.

## Your data stays yours

The program and your data are separate folders. The program (`bin/`, `duties/`, `crew/`, `dashboard/`) is what you cloned. Your registry, runs, notes, logs and settings live in your data folder, `~/.quarterdeck` by default (`QUARTERDECK_HOME` to change it). Update or delete the program any time without touching your data. `bin/qtdeck home` shows where everything is. The repository ships example files only (`config/projects.example.json` and others); your real registry is never inside it.

---

## More

Everything below is detail a first look does not need: how billing works, stack packs, using fewer tokens, the Brain and its connections, Helm, and the vendored files.

### Billing: your plan or an API key

Each duty is billed to your plan (the `claude` sign-in) unless you choose an Anthropic API key for it. An API key is the supported way to pay for automated and product use (see https://code.claude.com/docs/en/legal-and-compliance), and it keeps your subscription for your own work.

1. Store the key. It is read from standard input, never from an argument: `bin/qtdeck keys set anthropic`, paste the key, press Enter.  It goes into the same private store as connection credentials (the 0600 file, or the macOS Keychain if you chose it) and is never shown again; only "stored" or "not stored" comes back.
2. Choose the duties: `bin/qtdeck billing shipwright api` (or `plan` to go back), `bin/qtdeck billing seat modelmaker api` for one crew seat. `bin/qtdeck billing` lists them all.
3. Set caps, counted only for calls billed to the key, since local midnight: `bin/qtdeck billing cap daily 20` and `bin/qtdeck billing cap duty shipwright 5` (`off` removes one). At a cap the duty stops with NEEDS_HUMAN and says which cap. Each call is also given at most what is left.

A duty set to the API key never falls back to your plan: with no key stored it stops with NEEDS_HUMAN. A duty on the plan never gets an `ANTHROPIC_API_KEY`, even one set in your shell, so a stray key cannot quietly pay for it. `bin/qtdeck billing` lists each duty's billing; `bin/qtdeck doctor` shows whether the key is stored, in one line while every duty is on your plan. The settings are in your data folder, `config/billing.json`.

Not verified: this was built and tested against a stand-in `claude`, not the real CLI with a real key. That the real CLI bills a `-p` call to `ANTHROPIC_API_KEY` from its environment ahead of your sign-in, and how it reports a refused key, was not checked here. Try one cheap duty first and look at the API console before you move scheduled work over.

### Packs

A pack is a short note about one stack that the crew reads before it works on a matching project. The packs are the folders in `packs/`. The six infrastructure packs (aws, vercel-supabase, azure, google-cloud, cloudflare, fly) are labelled **experimental**: they were tested on small examples only, and every infra report says so in its footer. Read such a report as a second opinion, not a verdict. The tag shows when you attach a project. The python and typescript-node packs carry no tag.

### Using fewer tokens

Every model call is booked in `state/spend.jsonl` with its turns, output, new input, cache reads and cost. `bin/qtdeck spend` shows them per duty and per panel seat, and names the three dearest project and duty pairs of the last 7 days. Start there: a builder that takes a hundred turns costs far more than any prompt wording.

The settings live in `config/quarterdeck.env` (override them in `~/.config/quarterdeck/env`):

- **Spending limits.** Settings, Spending limits sets three dollar amounts: the most for one step of a job ($6), for one job ($15) and for one day of queued and scheduled work ($120). They are written to `config/quarterdeck.env` in your data folder, which wins over the shipped file; an empty box goes back to the default, and a limit above its default is marked. The limit for a step cannot be more than the one for a job. Inside a cycle, a call may spend only what is left of the cycle's limit, and a step that may not fit is not started. "May not fit" goes by the dearest of that duty's last 20 calls. When a cycle stops, its message says which limit it was: the call, the cycle, the day or the time for one call. The API key's own daily cap (`bin/qtdeck billing cap daily`) is separate from the limit for a day.
- **Reviewing every pull request.** `qtdeck run my-app surveyor --apply` sweeps the open pull requests and reviews each one once per commit. It skips drafts and bots, and reviews only pull requests from the repository's owner, members and collaborators; `QUARTERDECK_REVIEW_AUTHORS=all` also reviews strangers' (each one costs a model call, so set a daily limit first). It does at most `QUARTERDECK_MAX_ITEMS` (5) new reviews a run, newest activity first. To make it automatic: Settings, On a schedule, **New schedule**, **Review each new pull request**, **Every 10 minutes**, and that it may **write**. Reviews are read-only for the model; the harness posts the comment, and merging stays yours.
- **Starting a project with decisions.** Write your decision down in a few lines (what you chose, what you rejected, why) and run `qtdeck run my-app logkeeper --text notes.txt --apply`. It opens a pull request that adds `docs/decisions/NNNN-title.md`; once merged, every later review is shown the records whose paths or keywords match. Add a line to your `AGENTS.md` or `CLAUDE.md` telling agents to follow `docs/decisions/`.
- **A project with no decisions on record.** Attaching a folder now says whether `docs/decisions/` has records. If it has none, run `qtdeck run my-app logkeeper --suggest`: a read-only agent lists 3 to 6 choices the code already makes, each tied to real files, and asks you the reason it cannot see. Nothing is written to your project. Then `qtdeck run my-app logkeeper --pick 2 --why "your reason" --apply` opens a pull request for the one you choose.
- **Records kept elsewhere, or in another format.** Attaching a project finds its records wherever they are: any folder named `decisions`, `adr` or `adrs` that holds numbered `NNNN-slug.md` files (`docs/architecture/decisions/` works as well as `docs/decisions/`), and says how many and where. A record does not need `Paths:` or `Keywords:` lines: its status may be a `Status:` line or a `## Status` section, a review is shown it when the change touches a path the record names in backticks (only a path that exists in the project counts), and a record that names none is shown only when two words of its file name appear in the change or the issue. That matching is rougher than a `Paths:` line: add the lines to a record that is shown too often or never. A new record goes in the folder the project already uses.
- **Keeping the records honest.** `qtdeck records my-app` checks the records themselves: two records with one number, a file name or heading that does not carry its number, a name that can never be matched. It exits 1 when it finds one. It then lists **stale leads**: records still in force whose `Paths:` are gone from the default branch, or whose paths have had 20 or more commits since the record last changed. A lead is a reason to read the record again, not a verdict: a rule can stay right while its folder is busy. Nothing is rewritten. The logkeeper numbers a new record after the records on the default branch, on its own `decision/` branches and in open pull requests, so two proposals made at once do not take the same number.
- **What a change could break elsewhere.** For a project made of several parts, `qtdeck graph my-app` shows which part depends on which, worked out from the default branch each time: every folder with a `package.json` is a part, and a part depends on another when it lists that part's package name. The surveyor, inspector and marshal are then shown, for each pull request, the parts that depend on what it changed, and are told to check whether it could break them. For what a scan cannot see (queues, calls over HTTP, other languages) keep an optional file `docs/architecture/dependencies.json`: `{"services": {"billing": {"path": "services/billing/", "calls": {"users": "http /v1/users"}}}}`. `qtdeck graph my-app --check` lists where that file and the code disagree, and `qtdeck graph my-app --suggest` lists the calls the file is missing, as lines to add. The shipwright is told to keep the file in step in the same change that adds or removes a call, and it refuses to commit a change that makes the file disagree with the code where it agreed before. It never rewrites the file on its own: a new dependency should show up in the pull request. A project with no such parts gets no extra text in its reviews.
- **Turn caps.** `QUARTERDECK_MAX_TURNS_<DUTY>` stops a call after that many turns. The inspector and panels default to 20. The builder has no cap by default; with one set, a build that reaches it ends as "NEEDS_HUMAN: ran out of turns", keeps its partial work in the worktree and commits nothing. `QUARTERDECK_BUILD_FOCUS=on` also hands the builder the files the plan names and tells it to stop once the checks pass.
- **Skip when nothing changed.** A panel, inspector or surveyor call whose inputs match an earlier answered call of the last 7 days returns that answer without a model call and says "reused". The inputs are the prompt, the model, the tools and the commit of a clean working folder. `bin/qtdeck run ... --fresh` asks again. `QUARTERDECK_REUSE=""` turns it off.
- **Panels.** `--rounds auto` (or `QUARTERDECK_PANEL_ROUNDS=auto`) holds a second round only on the items where the seats contradict each other. `QUARTERDECK_PANEL_SMALL_LINES` sits fewer seats on a small target. `QUARTERDECK_MODEL_SEAT_<NAME>` picks a model for one seat. These are all off by default.
- **Shorter answers.** `QUARTERDECK_TERSE=on` adds a short rule to every prompt: say only what the contract needs, but never skip validation, security checks or the required fields. It is off by default because the measured runs did not show that review quality held.
- **Cache.** `QUARTERDECK_STABLE_PROMPT=on` keeps the long system prompt the same across worktrees, so it is read from the prompt cache instead of being written again.

### The Brain

The Brain, Helm and the social feeds are add-ons. In a new data folder they are off: switch the Brain on in Settings, and the others with `qtdeck addon on helm` or `qtdeck addon on social`. Where you already used the dashboard they stay on.

The Brain is one picture of your projects, your agents, what they remember and the services you connect. It is built from what you have added, so adding or removing a project changes it with no code edit. Click a dot to see what it is, what state it is in and where it leads. A blue ring is working, an orange one needs you. The counts on the picture are buttons that open a list. Pinch or scroll to zoom.

![The Brain](images/brain.png)

#### Connecting services

Gmail or Mac Mail, team chat, web analytics, the numbers for your posts on Facebook, Instagram, LinkedIn, Threads and X, and your Mac's calendar and reminders can be shown in the Brain. Each is a small script that calls the service's own API with a read-only credential, with no model in the path. Quarterdeck never posts to a social account.

```bash
bin/qtdeck connect gmail                     # asks for what it needs, with nothing shown while you type
bin/qtdeck connect list                      # every account, and when it last refreshed
bin/qtdeck connect remove gmail              # forgets it
```

A credential goes into a private file on your computer and is never shown again; it is never taken from an argument. Each service's file in `bin/integrations/services/` says what it reads and never reads, the steps, the permissions, how to revoke access and what was tested. A page for this is being designed again ([#298](https://github.com/ajmujaa/quarterdeck/issues/298)).

You can connect more than one account of the same service, for example a work and a personal Gmail: add `--account work`. A label is lowercase letters, digits and dashes, at most 24; the account every install already has is `default`. The Brain shows each account under its own name and never adds two together. Calendar, LinkedIn and Mac Mail stay one account each.

Credentials belong to one account. A second Gmail account needs its own Google client id and client secret, entered once for that label (they may be the same values as the first account's, but you enter them again), and its own sign-in: `python3 bin/integrations/google_oauth.py gmail --account work`. A labelled account never uses the default account's credentials. Its data is refreshed into `state/connectors/gmail/work/`, on the same schedule as the service.

### Helm, the optional voice

Helm is an assistant you can talk to and listen to. **It has no screen in this version:** it comes back with [#297](https://github.com/ajmujaa/quarterdeck/issues/297). Its parts are still here and still tested. Speech recognition (whisper.cpp), the voice (Kokoro) and the small language model that answers (llama.cpp) all run on your machine.

### Vendored files are hash-checked

The third-party files in `dashboard/assets/vendor/` (the font and three.js) are pinned by sha256 in `dashboard/assets/vendor/HASHES.json`. `python3 bin/vendor-verify.py` fails and lists any file that changed, was added or was removed; `python3 bin/selftest.py` runs it too. After updating a vendored file on purpose, run `python3 bin/vendor-verify.py --write` and review the diff (see `dashboard/assets/vendor/VENDOR.md`).

## Contributing

Issues and pull requests are welcome; read [CONTRIBUTING.md](CONTRIBUTING.md) first. To report a security problem, read [SECURITY.md](SECURITY.md); please do not open a public issue.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
