# 0012. Proven means it was attacked, and the harness counts the attempts

Status: accepted
Date: 2026-12-24
Paths: duties/inspector.sh, duties/planner.sh, bin/work.py, config/quarterdeck.env
Keywords: inspector, proven, unproven, broken, attempts, review, planner, split, size

## What was chosen

In ten real tickets the inspector called all nine finished builds proven. Two had to be rewritten: one crashed on a malformed reply, one could delete the owner's commits. Its rule was that a test which fails without the change is proof, and a build that brings its own test always meets that.

- **Three attempts to break it, in a form the harness reads.** The inspector lists three cases the tests do not cover, what the code does with each, where, and whether it holds.
- **The harness decides what they are worth.** No list, or one attempt that does not hold, and the verdict is never PROVEN.
- **A test nobody ran proves nothing.** The inspector says whether the project's check, or one on GitHub, really gets to the test of this change, and names the command that would. Anything but yes, or "needs no test", and the verdict is never PROVEN. Added after a build was called proven on a new test that failed the first time anyone ran it; the same model on the same build then named that test as not run.
- **The doubt is shown.** The card in the terminal and on the page says what the inspector is not convinced of.
- **40 turns instead of 20.** 20 stopped it on a real change. The money limit per call is unchanged.
- **The planner is told how much one ticket may hold:** about 20 minutes of building, and one ticket per program that changes. The tenth ticket asked for two and never finished.

## What it did on five of those builds

| Build | Before | Now | What I had to do to it |
|---|---|---|---|
| Long title | proven | broken: the crash, with its line | rewrite it |
| Throw away a job | proven | not convinced: the guard can be skipped | rewrite it |
| Edit the checks | proven | not convinced: the editor has no test | add that test |
| Today's cost | proven | proven | nothing |
| Merged jobs leave the list | proven | proven, wrongly: it misses the case that was asked for | extend it |

The planner, asked for the tenth ticket again, wrote two tickets in the right order, each naming the one it needs. Neither was built.

## Options rejected, and what each costs

- **Only ask for it in words:** tried on four of those builds. All four were still called proven.
- **A dearer model:** not needed for this. The same model found the crash and the deletion once it had to answer case by case.

## What is hard to reverse

- Nothing.

## What would make this wrong

- An inspection costs about $0.30 to $0.50 instead of $0.17.
- It was tried on five builds of one project. A case that does not matter may be reported as one that does not hold; the owner then reads one sentence more. Nothing is refused.
- The harness checks that three attempts are there, not that they are good ones.
