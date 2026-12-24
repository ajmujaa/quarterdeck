# 0005. The surveyor reviews a pull request at its own head, or not at all

Status: accepted
Date: 2026-12-24
Paths: duties/surveyor.sh, bin/selftest-surveyor.sh
Keywords: surveyor, pull request head, worktree, FETCH_HEAD, wrong branch, head moved

## What was chosen

The surveyor used to read the owner's live checkout, on whatever branch was open, so it could judge a diff against unrelated code. It now fetches the pull request's head, reads it in a throwaway worktree, and removes the worktree afterwards. The owner's branch and files are not touched.

- **No head, no review.** If the fetch fails, or the fetched commit is not the one GitHub reported, the run is an ERROR: no model call, nothing posted, nothing marked as reviewed. A sweep goes on to the next pull request.
- **A ref of its own, not FETCH_HEAD.** The reviewers of a cycle run in parallel in one checkout, and each fetch empties FETCH_HEAD first. With two other fetches looping, FETCH_HEAD was missing or wrong in 55 of 100 reads; a separate ref in none. The ref (`refs/quarterdeck/...`) is deleted with the worktree.
- **A folder per kind of run.** A sweep and a named review hold different locks and can reach the same pull request, so they do not share a worktree path.
- **Forks are still reviewed.** The surveyor runs no project command, so checking out a stranger's code to read it runs nothing.

## Options rejected, and what each costs

- **Fall back to the live checkout when the fetch fails:** brings back the wrong-code review, without saying so.
- **Review the new head when it moved:** the diff in the prompt and the commit on the record could then be of different heads.

## What is hard to reverse

- Nothing. It is one duty script.

## What would make this wrong

- A checkout whose `origin` is not the repository in the registry (a fork as `origin`): the fetch finds no such pull request, or another one, and every review ends in ERROR. The other reviewers already need the same `origin`.
