# 0015. One shared team of nine agents, and new screens built around projects

Status: accepted. Where it speaks of the old page beside the new screens, 0016 replaces it: the new screens are the only page.
Date: 2026-12-31
Paths: team/, .claude-plugin/, bin/team.py, bin/fleetview.py, bin/work.py, dashboard/app.html, dashboard/assets/brain.js, bin/dashboard.py, bin/forbidden_signals.py
Keywords: team, plugin, agents, live, map, project page, /app, team.md, links, review, settings, copy button, clipboard, theme, brain, history, font, Geist, system font, monospace, wide screen, sign-in

## What was chosen

**The team is a Claude Code plugin** with nine plain-named agents: Router, Designer, Builder, Tester, Reviewer, Screen reviewer, Fixer, Security and Infrastructure. The same files serve every project. What is special in one project goes in that project's `CLAUDE.md`, which agents already read, and an optional short `.claude/team.md`.

- A project with agents of its own shows and uses those, never both sets. Two reviewers with different instructions would leave Claude to pick one.
- Router, Designer and Infrastructure have no shell, and Router, Reviewer and Security have no edit tools. Reviewer, Screen reviewer and Security do have a shell, so for them "never edits" is an instruction and not a lock.
- `/team:run` leads the work in the owner's own session. The owner decides whether anything merges.

**The new screens live at `/app`**, beside the old dashboard: Live, Projects, History, a page per project, New work, Shared team, Brain and Settings. They read records that exist already, mostly through one address, `GET /api/team`. The old dashboard keeps every page and nothing is deleted. It gains a link to `/app` and the sign-in return, and its Brain takes the same drawing changes.

**A day's work never needs the old page.** Each of these was a jump back to the old look, so each is now a screen of `/app`:

- A finished job is reviewed there: what it had to do, the project's checks before and after, the reviewer's findings and the diff. It is merged, opened as a pull request or discarded from the same page. Discard shows the command that undoes it and keeps it on the page. The way back is Live while the job is listed there, and once it is decided the day of History it was opened from.
- Settings holds light or dark, the spending limits, adding a project (a read-only preview first, nothing is added before a yes), and the Brain switch. One link remains to the old page's settings for everything else.
- A project page can allow Quarterdeck to build there: it shows the one missing step (set a check, run it once) and then the button.

**One meaning for each word, on every page.**

- *Working:* an agent or a session that has reported a start and no end.
- *Needs you:* a job that waits for the owner: an answer, a plan to check, a review, a limit that was reached, or a job that failed or was stopped and has not been put away. Its row says why in a few words; a job that says no more than "Needs you" shows the first words of what happened.
- *Your turn in Claude Code:* a session whose turn ended and whose window has said nothing since. It stays listed for 8 hours, because silence is not an end.
- *Stopped reporting:* an end that never came. An agent is given up after 3 hours (one with no id of its own after its session has been silent for 30 minutes), and Claude's own answer after its session has been silent for 30 minutes. Neither is counted as finished.
- *Finished:* an end was reported.

**Live shows one row for the same work.** Seven runs of one agent on one task in one project are one row, "Reviewer ×7", and its detail lists the seven. Measured on the day this was written: 46 runs on screen became 6 rows.

**History is one day at a time,** with a strip per project, the runs grouped the same way, and the jobs that ended that day with their outcome and cost. Opened for one project it shows that project's runs, and it says that today's spending is still every project's.

**The look was chosen from three.** Three designers each restyled the same page, and three judges scored them: one for the owner's eye, one by measurement, one as a developer. Two judges preferred the denser design. The calmer one was kept, because the owner asked for calm and literal screens, and every defect the judges measured in it was then fixed (state shown beside each title, one main button on a job that needs you, labels cut to two lines, a narrower list on small windows).

- One font family, Geist. The owner saw the same page in five fonts (the computer's own, Inter, Geist, IBM Plex Sans, Space Grotesk) and picked it on 2027-01-01. It was drawn for developer tools, its capitals stand exactly in the middle of a line, its figures can be set at one width for the columns of times, and it looks the same on every computer. It ships as one variable file of 70 KB, which also holds the Latin letters of Polish or Turkish names and Cyrillic. What you would type or paste (a command, a branch, a file path, a diff) is in the computer's own monospace.
- Four sizes (12, 14, 16, 20) and three weights. Every cell of a row starts on the first line of text, and one line of a row is bold. Figures are tabular only where they stand in a column. A long path or command breaks after a slash, never inside a name.
- Colour says status: blue is working, orange needs you, red failed or destructive, grey is idle or finished. Blue is also a link and the one filled button on a screen, and nothing else is coloured. A selected row is grey where its details are beside the list; on a narrow window a row opens a page of its own and none is marked. The Brain uses the same colours and the same words for the same states: a working dot has a blue ring set apart from it, because the blue alone was too close to the colours of the dots to be seen.
- Text is at most 800px wide (a diff may take more). On a wide window a side pane sits beside the page it belongs to; on a narrow one it goes under it, the menu becomes a strip on top, and every control is at least 44px high for a finger (the buttons on the Brain's picture stay 28px, so a name is never pressed in place of its neighbour).
- On a very wide window (from 1680px; the owner's is 3440px) the page does not stay in the left corner. The menu and the Live list stay on the left, as in a Mac app; the block of each page sits in the middle of its pane with its bar on the same edge; and what has room stands side by side: the sections of Settings, the sections of a job on Live, and the diff of a review beside its summary, from the width where the diff is no narrower beside it than under it. A review with no diff to show is one column in the middle like any other page. Text still stops at 800px.
- Light and dark follow the computer, or the choice in Settings. The choice is shared with the old page (`quarterdeck.theme`). The Brain follows it too.
- The Brain can be stopped from turning, and it does not turn when the computer asks for less motion.

**A command you must run has a Copy button.** The privacy scan allowed one clipboard write, in one function of `index.html`. It now allows the same function, once, in `app.html`, and still fails on every read and on any other write. This widens a privacy rule, so it is listed for the owner in the pull request.

**Keys never spend, stop or remove.** Cmd K (Ctrl K off a Mac) jumps to a page, J and K move through Live and can be switched off in Settings, Escape goes back. Anything that costs money or deletes work needs a click, and the risky ones ask first in the page's own dialog.

**A command to resume a session** (`claude --resume`) is shown only when that session began in a folder with the project folder's name (the folder itself, a folder inside its checkout, or a worktree of the same name) and its window is over or silent. Resuming a live window from a second terminal would fork it.

**A job that was decided already offers nothing.** Merged, discarded or closed elsewhere, it opens with how it ended and no merge, pull request or discard button.

**A diff shows every character it holds.** An escape or a text-direction character in a changed file is written out as its code (`<U+202E>`), so nothing can be hidden from the reader or reorder what is read before a merge.

**`qtdeck dashboard` still opens the old page.** First-run setup lives there, and the sign-in link's shape is fixed by a security test. A tab that opens `/app` without a link shows the command, notes the time and the page it asked for in the browser (`quarterdeck.return`, never a sign-in link), and the old page sends the next sign-in within ten minutes back to that page, once. Making `/app` the default is a later, separate step, after setup has moved.

**A fact is on a page once.** On a project's page a working agent is its row in the team, and that row opens the run; an agent on several tasks has a row for each. "Working now" lists only what has no row below it: a job, or Claude itself answering.

**Git is asked at most every 15 seconds.** The page asks for its data every 5 seconds, and each job costs a few git calls. Any change made through the page clears the kept answers first. A read that gets no answer in 20 seconds is given up, so one that hangs cannot hold up the next one; when it is the five-second update, the page then says since when it is not updating, in its own words and not the browser's. A part of a page that reads for itself (a day of History and its jobs that ended, a review, the Brain) says so in its own place with "Try again" and keeps what it already had when a later read fails; a day of History and its jobs that ended come back by themselves once Quarterdeck answers (the jobs that ended after a minute at most, when only their own read had failed), also while the keyboard rests on the day picker.

**Links between projects** are suggested when one project's notes name another, with the line quoted. The owner says yes or no, and that answer is the only thing stored (`config/links.json`).

**Projects is a sorted list:** what needs the owner, what is working, what worked this week, and the quiet ones folded away. A link is shown where it is useful: on the project's own page ("If you change it, also check"), and in the `/team:run` command that New work writes.

**The Brain stays**, as the page to show people. It is a page of the new screens too, with their menu and side panel, a full screen button, and the same 3D drawing (assets/brain.js). A project lights up while a Claude Code session works in it. On the new screens a name on the picture is a button and opens what its dot opens. On a narrow window a dot or a count you choose brings its details into view, and closing them shows the whole head again.

## Options rejected, and what each costs

- **A map of boxes and arrows:** built first. On the owner's ten real projects only two links were found, so it was mostly loose boxes, and each added project made it harder to read.

- **Restyle the old page in place:** 5,800 lines with about 20 pages. The confusion is in the structure, not the colours.
- **Copy the agents into each project:** simple, but every improvement has to be copied again to each one.
- **Claude Code's own agent view:** a good list of background sessions. It gives an agent inside a session no row of its own, and on the day this was decided it missed a session that had been open for four days.
- **A drawn timeline of labelled bars for History:** with 70 short runs in a day the bars were too thin to read. A strip per project and a list replaced it.
- **The denser design:** more rows per screen and the measurement judge's favourite. It put boxes inside boxes and used three sizes of small type, which is what the owner called confusing in the old page.
- **A "Working now" list above the team on a project's page:** built first. A working agent was then on the page twice, in the same words, one row under the other.
- **Space Grotesk on the new screens:** built second, because the website and the old page use it. The owner looked at both and asked for the change. Its letters are wide and have a voice of their own, which suits a headline more than rows of names and times. Cost of any other font, accepted: until the old page is gone the two pages are in different typefaces.
- **The computer's own font on the new screens:** built third. No file to load, and the face of the Mac apps these screens are modelled on. It looks different on each system.
- **Filling a wide window edge to edge:** rows 3,000px long are hard to follow from a name to its time, and a sentence that long is hard to read.
- **One narrow column in the middle of the whole window, menu included:** it looks like a website, not an app, and moves the menu away from the edge where the pointer finds it.
- **Commands in the text font:** the old page does this under its one-font rule. A command set like a sentence is easy to misread and looks like prose to a developer.
- **A black Brain on a white app:** built first, and the owner saw it at once. A show piece that ignores the theme reads as a different product.
- **The browser's own confirm box:** it freezes the page, cannot be styled and cannot be tested. The page has one small dialog of its own.
- **A coloured, highlighted diff:** needs a library. Green and red line backgrounds are enough to decide on a change.
- **A link to the old page for review and settings:** less to build, but every jump changes the look and the owner has to learn two places.

## What is hard to reverse

- The plugin's name, `team`, is part of every agent's name in the records (`team:reviewer`).

- A run's id now includes its start time, so one agent that runs twice is two rows. Anything that stored the old ids would no longer match; nothing does today.

## Known limits

- Two agents of the same type started in the same second can swap task labels. The hook reports the task before the agent has an id.
- A name on the Brain can cover a small dot beside it. Names are placed from the top down, so each stays by its own dot, and they are kept clear of each other and of the count buttons. A name at the right edge goes left of its dot; it is placed last and steps up when another name is in its way.
- On the Brain of the new screens a connected service with unread items has no rim. It was counted as "Just finished", which it is not; its details still say how many are unread.
- Jobs still name their steps after the ship (Purser, Shipwright, Surveyor) while the shared team uses plain names. The Steps list says what each one does; renaming them everywhere is its own change.
- A character Geist does not have (Arabic, Chinese, a symbol such as ⌘) is drawn in the computer's own font. Nothing on the page depends on an exact width.
- On a wide window pages have different left edges (a single column, a page with a side pane, Settings, Live, a review), because each is centred in its own pane. Inside one page, and from job to job on Live, the edge does not move.

## What would make this wrong

- The owner opens `/app` on fewer than three days in its first full week. Then the team is worth keeping and the screens are not.
