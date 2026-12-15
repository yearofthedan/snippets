---
name: mainline
description: Use to plan a change against the project's warp model and build it in blocks of commits on the checkout this session runs in, for a harness worker or any checkout given to one change. The harness verifies and ships it.
---

# Building a change on the mainline

The mainline flow of building-in-blocks, for a checkout that holds one change, such as a harness worker's `/work`. Every block is built and committed on the checkout's own branch, and the harness ships the finished change. Plan and build as building-in-blocks says; this skill fills in its two flow steps.

- **Set up the block** in the checkout this session runs in, on the branch it is on.
- **Land the block** by committing it there. `origin` is read-only: `git fetch origin` shows the current `main`. When the last block has landed, tell the builder the change is ready to ship.
