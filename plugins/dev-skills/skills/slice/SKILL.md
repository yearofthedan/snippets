---
name: slice
description: Use when the builder asks to slice an epic or what's next on one, or asks what to pick up next and the backlog is empty. Walks the epic's demo against the app as it is today and proposes backlog entries for what is still missing, in demo order, for the builder to agree.
---

# Slicing an epic

For the main session, when the builder asks to slice an epic or what's next on one. When they ask what's next without naming an epic, answer with the backlog's first entry and stop there; slice only when the backlog is empty. This skill writes backlog entries: `implement` takes one entry at a time as the change it plans.

## What the project supplies

- **The roadmap**: the epics not yet done, in build order, on the page itself or each linked to a page of its own. Each epic has an outcome, a demo, "is" and "is not" lines (its scope), its risks and its done-when lines (what must be true to finish it). Default: `docs/roadmap.md`.
- **The backlog**: where entries go, their shape and their tags. Default: `docs/backlog.md`, which says how an entry is written.
- **What is built**: the approved scenarios and journeys, and the project's task for running the app as a user gets it.
- **The product's words**: the product doc and the glossary or ubiquitous language, which a demo step must agree with.

## Slice

1. **Pick one epic.** Take the one the builder names, or otherwise the first in the roadmap whose demo does not fully work yet. Slice only that one. Later epics stay whole, because entries written now go stale before their turn.
2. **Read the epic against today.** Read its demo, its "is" and "is not" lines and its risks, then the product doc, the glossary and the decision records the epic cites. A step that contradicts what exists, the product doc or the epic's own "is not" lines is not sliced: propose new wording for it to the builder, since the demo is theirs. For example, the demo opens a second item in a new project, but new projects now start with one.
3. **Walk each demo step.** For each step, find what shows it works today: an approved scenario or journey whose outcome is the step's outcome, cited by file. Where none does, run the app and try the step as the user would. Give each step one verdict: works, with the file or run that shows it; partly works, with what the user would still miss; or does not work. Code that exists is not a step that works: the user has to see what the demo says.
4. **Check what is already written down.** A backlog entry or an agreed scenario that already covers a missing step is cited, not written again.
5. **Draft one entry per gap, in demo order.** One entry for each thing the user would see differently; a step that needs two such things gets two entries, and two steps that need the same thing share one. Each entry names the epic and its step, what the user does and should see, and what happens today, with the evidence from the walk. Tag it as the backlog says. Say what is missing, not how to build it: `implement` settles scenario wording, blocks and design questions in its plan.
6. **Cover what the demo doesn't.** Where no demo step reaches an "is" line or a risk, and nothing built shows that the line is met or the risk is handled, draft an entry for it. Draft entries for unmet done-when lines last, such as the demo running as one journey.
7. **Show the builder.** Show the walk, with each step's verdict and evidence, then the drafted entries in order. Say which to pick up first and why. Add nothing to the backlog until the builder says yes.
8. **Add the agreed entries** to the backlog, in demo order, as one commit.

## When every step works

Say so, with the evidence for each step and each done-when line, and propose taking the epic off the roadmap. Then offer to slice the next one.
