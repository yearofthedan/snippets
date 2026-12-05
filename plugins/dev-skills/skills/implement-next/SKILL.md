---
name: implement-next
description: Use to plan a change against the project's warp model and build it straight onto main in blocks of commits, test first, each reviewed and pushed when green.
---

# Implementing a change on main

For the main session, building a change the builder has described in a repo that declares its modules in `warp.yaml`. This session plans, reviews and pushes; `execution-agent-next` builds each block.

The plan and each block's notes live under the agent directory that `omp config path` prints (`~/.omp/agent` by default), in `implement-next/<repo>/<change>/`: `plan.md`, and `<block>.md` for each block's notes.

## Plan

1. **Read the model.** Read `warp.yaml`, run `warp model`, and read the decision records the change touches.
2. **Narrate the change.** Step through what has to exist for the goal to be met, in the feature's own order, one piece per step. Each step places its piece in a module and says why: "a new card for X is a component, so it goes in `ui` under the component archetype"; "parsing the URL isn't domain logic, so it goes in `utils`". Where nothing fits, say so: that is where the design is. Mark each step that is a
   - **model change**: it adds or changes a module, archetype or reach in `warp.yaml`;
   - **decision**: it settles something a later reader will need the reason for, which writing-adrs judges. A decision can sit in code, tooling or process as well as in `warp.yaml`;
   - **preparatory refactor**: it lands cleaner if existing code changes shape first, weighed as weighing-options says;
   - **scenario**: an outcome the builder could see, which becomes a scenario test.
   A question a short probe can settle (what a library does, whether an approach works here) is probed outside the working tree, and the step cites the run.
3. **Name the tools.** The skills, `./do` tasks, hooks and agents the steps need.
4. **Cut blocks.** Group the steps into blocks of a few commits, each reviewable on its own. Order blocks by dependency and risk: refactors first, a decision before what rests on it. Each block names its steps and why it sits where it does: "block 1 splits the store, so steps 4 and 6 land on a clean seam".
5. **Get it reviewed.** Send the plan to an agent for feedback on the approach. Where a step crosses a trust boundary (input, storage, network, sign-in, an adapter), edits config, or adds a package, send it to another agent for a STRIDE review too. Give each the plan and the repo alone, and weigh each point on its merits.
6. **Ask only what is open.** A design, product or implementation question still open goes to the builder, and its part waits for the answer. With none, start.

What lasts lands as decision records, model changes, scenarios and commits.

## Build, one block at a time

1. **Set up the block.** Make a worktree on a block branch: `git fetch origin && git worktree add ../<block> -b <block> origin/main`. Make the block's model changes there yourself, with the builder's yes, and commit them.
2. **Dispatch** `execution-agent-next` with the block, the plan file, its notes file and the worktree.
3. **Read the notes when it returns.** Each case shows its red before its green, and each hook finding what was done about it. A hook that could not run stops the block until the builder has seen it, and a limit changes only with the builder's yes. A stop goes to the builder before the block is dispatched again.
4. **Review the block**: the reviewer agent on the block's commit range, against the plan, and the block's prose (commits, comments, docs) against the writing rules. Fix what it finds.
5. **Push to main when green**, from the block's worktree with `git push origin HEAD:main`, once the project's check passes and mutation testing on the changed files meets the project's break. A surviving mutant goes through mutation-triage. A push refused because `main` moved: rebase the block's unpushed commits onto `origin/main`, run the check again, and push.
