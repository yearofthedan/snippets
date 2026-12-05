---
name: implement-next
description: Use to plan and build a change straight onto main behind warp's guardrails: a narrative that places each piece in the model, blocks of commits built test first, each reviewed and pushed when green.
---

# Implementing a change on main

For the main session, building a change the builder has described in a repo that declares its modules in `warp.yaml`. This session plans, reviews and pushes; `execution-agent-next` builds each block.

## Plan

1. **Read the model.** Read `warp.yaml`, run `warp model`, and read the decision records the change touches.
2. **Narrate the change.** Step through what has to exist for the goal to be met, in the feature's own order, one piece per step. Each step places its piece in a module and says why: "a new card for X is a component, so it goes in `ui` under the component archetype"; "parsing the URL isn't domain logic, so it goes in `utils`". Where nothing fits, say so: that is where the design is. Mark each step that is a
   - **model change**: it adds or changes a module, archetype or reach in `warp.yaml`;
   - **decision**: it settles something a later reader will need the reason for, which writing-adrs judges. A decision need not touch `warp.yaml`;
   - **preparatory refactor**: it lands cleaner if existing code changes shape first, weighed as weighing-options says;
   - **scenario**: an outcome the builder could see, which becomes a scenario test.
   A question a short probe can settle (what a library does, whether an approach works here) is probed outside the working tree, and the step cites the run.
3. **Name the tools.** The skills, `./do` tasks, hooks and agents the steps need.
4. **Cut blocks.** Group the steps into blocks of a few commits, each reviewable on its own. Order blocks by dependency and risk, not by the narrative: refactors first, a decision before what rests on it. Each block names its steps and why it sits where it does: "block 1 splits the store, so steps 4 and 6 land on a clean seam".
5. **Get it reviewed.** Send the plan to an agent for feedback on the approach. Where a step crosses a trust boundary (input, storage, network, sign-in, an adapter), edits config, or adds a package, send it to another agent for a STRIDE review too. Give each the plan and the repo, nothing of the conversation, and weigh each point on its merits.
6. **Ask only what is open.** A design, product or implementation question still open goes to the builder, and its part waits for the answer. With none, start.

The plan is a working file in `.omp/agent-notes/`. What lasts lands as decision records, `warp.yaml`, scenarios and commits.

## Build, one block at a time

1. **Set up the block.** Make a worktree on a block branch: `git fetch origin && git worktree add ../<block> -b <block> origin/main`. Make the block's model changes to `warp.yaml` there yourself, with the builder's yes, and commit them.
2. **Dispatch** `execution-agent-next` with the block, the plan file and the worktree. The builder's checkout is never the one written in.
3. **Test first, seen red.** Each case runs and fails for the right reason before its code is written. The notes record each red, then its green.
4. **Act on warp's feedback.** The edit hook reports findings, or that it could not run; the latter stops the block until the builder has seen it. Each finding the hook reports is fixed in the block or taken to the builder, and noted. A limit is never raised to get past one.
5. **Commit**, each commit naming its block.
6. **Review the block**: the reviewer agent on the block's commit range against the plan. Fix what it finds.
7. **Push to main when green**, from the block's worktree with `git push origin HEAD:main`, once the project's check passes and mutation testing on the changed files meets the project's break. A surviving mutant goes through mutation-triage. A push refused because `main` moved: rebase the block's unpushed commits onto `origin/main`, run the check again, and push.
