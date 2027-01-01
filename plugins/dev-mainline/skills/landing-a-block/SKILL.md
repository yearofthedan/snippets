---
name: landing-a-block
description: Use when implement sets up, lands or finishes a block in a checkout that holds one change.
---

# Landing a block in the checkout

For the main session running `implement` in a checkout that holds one change. Blocks ship through an `integrate` tool where one is installed; without one, the builder ships the branch.

## Set up

Build the block in the checkout this session runs in, on the branch it is on. Dispatch `execution-agent` with the checkout's absolute path as the directory to build in. Dispatch it only once the previous one has returned its final result: a message saying the work is done can arrive while it is still committing or running checks.

## Land

A block lands when its commits are on that branch and the project's check passes on them. Then call `integrate`. It rebases the branch onto `origin/main`, asks for the branch to be shipped and returns, so set up the next block while it ships. Its answer arrives as a message. Fix a failure in the block being built: the next `integrate` carries the fix. When a rebase stops on a conflict, resolve it, run the check again and call `integrate` again. When it sends nothing, carry on: the builder ships the branch.

## Finish

Once no verifier finding is left to fix, call `integrate` with `done`. It waits until the change ships, and then this session ends. A failure comes back as its result: fix it in a new commit, run the check, and call `integrate` with `done` again. When it sends nothing, tell the builder the change is ready to ship from this branch.
