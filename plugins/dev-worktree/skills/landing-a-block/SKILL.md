---
name: landing-a-block
description: Use when implement sets up, lands or finishes a block: each block is built in a worktree cut from origin/main and pushed to main.
---

# Landing a block from a worktree

For the main session running `implement` in a checkout that sessions share through worktrees.

## Set up

Make a worktree on a block branch, cut from the remote's `main`: `git fetch origin && git worktree add ../<block> -b <block> origin/main`. The block is built there, and its absolute path is the directory the dispatch names.

## Land

Push from the block's worktree with `git push origin HEAD:main`. If the push is refused because `main` moved, fetch, rebase the block onto `origin/main`, run the check again, and push.

## Finish

Once no verifier finding is left to fix, tell the builder the change is on `main`.
