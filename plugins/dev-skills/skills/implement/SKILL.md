---
name: implement
description: Use to plan a change against the project's warp model and build it in blocks, test first, each reviewed and landed as one commit when green, with the whole change verified against the plan before the last block lands.
---

# Implementing a change

For the main session, building a change the builder has described in a repo that declares its modules in `warp.yaml`. This session plans, reviews, documents and lands each block; `execution-agent` builds its code and tests.

Each block is set up and landed, and the change finished, as the `landing-a-block` skill says. Before planning, check that the skills available to you hold exactly one `landing-a-block`, bare or under its plugin's name: `omp skill list` shows `<plugin>/landing-a-block`, and Claude Code lists `<plugin>:landing-a-block`. If they don't, stop and tell the builder which ones you found.

The plan and each block's notes live under the agent directory, in `implement/<repo>/<change>/`: `plan.md`, and `<block>.md` for each block's notes. In omp, `omp config path` prints the agent directory; in Claude Code, it is `~/.claude`.

## Plan

1. **State the goal.** One line at the top of the plan: what the user will be able to do or see, covering everything agreed, not only the case in the title.
2. **Read the model and the standards.** Read `warp.yaml`, run `warp model`, and read the decision records the change touches. Read the repo's standards for what the steps will write, including its testing standard, because the plan settles what those standards govern before any file is opened.
3. **Narrate the change.** Step through what has to exist for the goal to be met, in the feature's own order, one piece per step. Each step places its piece in a module and says why: "a new card for X is a component, so it goes in `ui` under the component archetype"; "parsing the URL isn't domain logic, so it goes in `utils`". Where nothing fits, say so: that is where the design is. Mark each step that is a
   - **model change**: it adds or changes a module, archetype or reach in `warp.yaml`;
   - **decision**: it settles something a later reader will need the reason for, which `writing-adrs` judges. A decision can sit in code, tooling or process as well as in `warp.yaml`;
   - **preparatory refactor**: it lands cleaner if existing code changes shape first, weighed as `weighing-options` says;
   - **scenario**: an outcome the repo's testing standard says gets a scenario, or, where it has no such rule, one the builder could see. Write its full wording in the plan, in the form the repo's standards give.
   A question a short probe can settle (what a library does, whether an approach works here) is probed outside the working tree, and the step cites the run.
4. **Name the tools.** The skills, project tasks, hooks and agents the steps need.
5. **Cut blocks.** Group the steps into small blocks, each reviewable on its own. Order blocks by dependency and risk: refactors first, a decision before what rests on it. Each block names its steps and why it sits where it does: "block 1 splits the store, so steps 4 and 6 land on a clean seam".
6. **Check the plan.** Run these checks before anyone reviews it:
   - **Each promise has a test.** List in the plan every behaviour its steps promise, including what a step says never happens, each beside the test or scenario that fails if the promise is false. A promise with none is a gap: give it a test in a step, or take it out of the plan.
   - **Each path has a case.** Where a behaviour can be reached by more than one path (an input type, an engine, a combination of parameters), list each behaviour against each path. Every pair gets a test, or a line saying why it needs none and what that case does when run on the current code.
   - **What works today still works.** Where a step replaces, narrows or caches something that works, list the ordinary cases it handles now, such as each common kind of config a parser accepts, or one command run straight after another where a cache sits between them. Run each on the current code and, where the step imitates another tool, on that tool too. Each case gets a test in a step, marked as a case that already works, unless a test already covers it.
   - **Nothing beyond the smallest plan.** Write down the smallest change that meets the goal, then list each step, module, type or test the plan holds beyond it. Keep one only for something that exists now. Cut anything kept for later or for symmetry, or put it to the builder as follow-on work.
   - **Each question is worth asking.** Every option meets the goal, and the question shows what the builder would be judging, such as the actual wording. Cut an option that doesn't meet the goal. If one is left, it's the plan, not a question.
7. **Get it reviewed.** Send the plan to an agent for feedback on the approach and on the checks in step 6. Where a step crosses a trust boundary (input, storage, network, sign-in, an adapter), edits config, or adds a package, send it to another agent for a STRIDE review too. Give each the plan and the repo, not this conversation, and weigh each point on its merits.
8. **Get the builder's go.** Show the builder the reviewed plan: the narrative, the blocks, the model changes, the decisions and the full wording of each new or changed scenario. Where the repo's standards say how scenarios are agreed, follow them. Ask any design, product or implementation question still open. Start building once the builder approves the plan.

The plan and notes are working files: what lasts goes into decision records, model changes, scenarios and commits.

## Build, one block at a time

1. **Set up the block** as `landing-a-block` says, and note in the plan the commit it starts from, `<start>`. There, make the block's model changes and write the decision records it rests on yourself, as the approved plan names them, then commit both.
2. **Dispatch** `execution-agent` with the block, the plan file, its notes file and the directory to build in. Name the skills the block needs, since an agent reads none unprompted; a block that changes what the user sees needs `designing-ux`. Name the steps it must not take too, such as a mutation run, triage or the next block, which an agent that can see the plan will otherwise run.
3. **Read the notes when it returns.** Check that each test shows its red before its green, or, for a case that already works, its green before the change. A stop goes to the builder before the block is dispatched again.
4. **Review the code.** Have `block-reviewer` check `<start>..HEAD` against the plan. Where the range changes a `warp.yaml`, have `warp-reviewer` check that change, unless it has already judged each changed `warp.yaml` as it now stands. Give `block-reviewer` the plan file, the range and the directory, and `warp-reviewer` the range and the directory, and tell neither what to look for. A change with one block skips `block-reviewer` here, because the verifier covers the same ground before the last block lands. Judge each finding, then dispatch `execution-agent` again with those worth fixing in code, fix those in doc pages yourself, and note in the plan any you skip. Tell the builder what `warp-reviewer` refused and what was done about it; each rule it lists under **Builder decides** is the builder's to decide before the block lands.
5. **Write the docs** for what the block built, including each page the notes list as out of date, and commit them. Where the block changed a doc page, decision records included, have `prose-reviewer` check it, once per block: give it `<start>..HEAD -- <pages>`, naming those pages. Answer each question it asks by reading the code. Make the fixes worth making yourself and commit them, with no second review, noting in the plan any you skip.
6. **Verify the change before the last block lands.** Landing can put the block on `main`, so a fault found afterwards has already shipped. Once the last block's docs are written, dispatch `verifier` with the plan file, the directory and `<base>..HEAD`, where `<base>` is the commit the plan was written against — record it in the plan when you write it. Judge its findings as in step 4 and fix them in this block. Have `block-reviewer` check the commits that fix the code, even in a change with one block. Where a fix makes a doc wrong, correct the doc yourself, with no prose review.
7. **Squash the block** into one commit, its model changes, decision records and docs included, once mutation testing meets the project's break threshold on every source file that `git diff --name-only <start>..HEAD` lists. A surviving mutant goes through `mutation-triage`. Leave any commit already on the remote as it is, and squash only those after it. Write the message as `CONTRIBUTING.md` says, saying what changed and why; it gets no review.
8. **Land the block** as `landing-a-block` says, once the project's check passes on the squashed commit.
9. **Finish the change.** Once the last block has landed, tell the builder which reviewer and verifier findings you skipped, and why, as the plan notes them, and finish as `landing-a-block` says.
