---
name: implement-next
description: Use to plan a change against the project's warp model and build it straight onto main in blocks of commits, each built in a worktree of its own and pushed when green.
---

# Implementing a change on main, from worktrees

The worktree flow of building-in-blocks, for a repo where several sessions share one checkout: each block is built in a worktree of its own and pushed to `main` from there. Plan and build as building-in-blocks says; this skill fills in its two flow steps.

- **Set up the block** in a worktree on a block branch: `git fetch origin && git worktree add ../<block> -b <block> origin/main`.
- **Land the block** by pushing to main from its worktree: `git push origin HEAD:main`. A push refused because `main` moved: rebase the block's unpushed commits onto `origin/main`, run the check again, and push.
