---
name: landing-a-block
description: Use when implement sets up or lands a block in a checkout that holds one change.
---

# Landing a block in the checkout

For the main session running `implement` in a checkout that holds one change, such as a harness worker's.

## Set up

Build the block in the checkout this session runs in, on the branch it is on. Dispatch `execution-agent` with the checkout's absolute path as the directory to build in.

## Land

A block lands when its commits are on that branch and the project's check passes on them. When the last block has landed, tell the builder the change is ready to ship from this branch.
