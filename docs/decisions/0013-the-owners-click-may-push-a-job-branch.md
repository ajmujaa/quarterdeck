# 0013. The owner's click may push a finished job's branch and open a pull request

Status: accepted
Date: 2026-12-24
Paths: bin/work.py, bin/dashboard.py, dashboard/assets/work.js
Keywords: open as pull request, push, local branch, decide view, discard, merge command

## What was chosen

A local job ends on a local branch, as one commit, or two when the crew fixed something the surveyor found. The Decide view offers **Open as pull request**: it pushes that branch and opens a pull request for it. It is the paired user's click, like Merge (record 0003), and no duty can reach it.

- It pushes the exact commit the page showed. If the branch moved since, it is refused.
- It never pushes the default branch and never forces.
- Nothing is sent when a line of the change, a commit message or the text looks like a credential.

**Discard** deletes the branch only when it is exactly what the crew built, and gives the command that brings it back. There is no button that merges into the local default branch: the page gives the command to copy.

## Options rejected, and what each costs

- **Only print the git and gh commands:** safest, but the owner has to leave the page at the moment they decide, and nothing scans what they push.
- **Merge into the local default branch from the page:** record 0003 asks for its own record and a typed confirmation. Nobody has asked for it.

## What is hard to reverse

- A pushed branch is public to everyone who can read the repository. Closing the pull request does not unsend it.

## What would make this wrong

- A way for a model to trigger the click, or a push of anything the page did not show.
