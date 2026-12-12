---
name: writing-adrs
description: Decide whether a technical choice needs an architecture decision record, and write or reassess one. Use whenever a choice changes the architecture, while planning or building a change, or when a fact a record rests on stops being true.
---

# Writing ADRs

An ADR records a technical choice between real alternatives, made on the facts known when it was last assessed. It
says why, for someone about to change the choice or what rests on it. It enforces nothing: the rule a decision leads to
lives in a standard, a lint rule or a test. One record per question, listed in an index.

## What the project supplies

- **Records folder.** Default: `docs/adr/`, with its index in `README.md` there. The index carries the line in
  [How an agent uses a record](#how-an-agent-uses-a-record), and the project's agent instructions link to the index.
- **Architecture doc**, if the project keeps one: each record is linked from the part it explains, and it holds the
  principles that are not records.
- **Product docs**, if the project keeps them: each product decision a record rests on is linked there.

## Does it need a record?

Write one only when all four hold:

1. **There was a real alternative.** A reasonable person could have chosen differently.
2. **Reversing it is expensive.** It shapes stored data, structure, or what other code relies on.
3. **The code can't answer "why is it like this?"**
4. **It rests on facts that could change.** A belief that would hold whatever the facts, such as "a well-structured
   core with ports lets a system evolve", is a principle: it goes in the architecture doc, stated once with its reason.
   The tell is a record whose Holds while lines are weak or invented.

Everything else goes somewhere else:

| It is… | It goes in |
| --- | --- |
| A product decision: what the user sees, can do, or is offered | The section of the product docs about its subject, written as how the product works and why. A record that rests on it links to it |
| A rule the code must follow | A standard, a lint rule or a test. The rule cites the standard |
| A convention that is cheap to change (file names, folder names, test style) | The repo's agent instructions, or a lint rule |
| A detail of how a decision is carried out (timings, syntax, port names) | The code, a check, or a doc beside it |
| A tool beside the chosen one, cheap to swap | The docs that list the tools. It touches the record only when it tests a Holds while line |

## The record

File `NNNN-short-title.md` in the records folder, the next number in order. A number stays with its question. The
title names the question, not the answer ("Whether the app runs a server", not "No backend"), so it still fits when a
reassessment changes the answer.

```markdown
# N. Title

Assessed: YYYY-MM-DD

## Context

## Options considered

## Decision

## Consequences

## Holds while
```

- **Context** states the question, then the forces at play, such as constraints, quality targets, design principles
  and facts about the platform or the team, as facts in value-neutral language, and where they pull against each
  other. Measurements taken to decide go here, linked to the run.
- **Options considered** is a table: one row per relevant option, the chosen one included, named in a few words, and
  one column per force.
- **Decision** says what was chosen and which forces decided it, in full sentences and the active voice, at the level
  that stays true while details change.
- **Consequences** says what the decision commits us to: what becomes easy, what becomes hard, and what is now ruled
  out.
- **Holds while** lists what the decision rests on, one line each. A line opens with its kind and ends with what would
  show it false:
  - **Checked:** a fact, with its source. "Checked: folder access can lapse between visits (source). Wrong once
    browsers keep it for good."
  - **Decided:** a decision made elsewhere, such as a product decision, how the project works, or another record,
    linked to where it is made. "Decided: the prose is readable in the folder (product doc). Wrong if the product
    doc changes it."
  - **Assumed:** a belief. "Assumed: writing to the folder in the background keeps up with real typing. Wrong if a
    real project shows lag or lost writes."

  A belief about users is an assumption until users show it. A choice not yet proven in use carries the assumption
  that proving it would settle. A line links to a target, such as a quality target, rather than stating its figure.

Every sentence stays true until the decision changes, so the record leaves out where the work stands today ("two
specs so far") and any list that can change while the decision holds, such as the side tools or how many rules exist.

The record is one or two pages, written as a conversation with a future developer about the choice as it stands: full
sentences in paragraphs, with bullets only for parallel items. It names no person.

## After writing

- Add a row to the index: its number, its question and its decision in a few words.
- Link the record from the part of the architecture doc it explains, if the project keeps one.
- Re-read the record against the four tests and the table above. A record that fails one is deleted, not softened.

## Reassessing

A record is reassessed when a Holds while line stops being true, or a new option appears. The reassessment rewrites
it in place: the forces, the options and the decision as they stand now, and a new Assessed date. An option that is no
longer relevant is dropped. The option being replaced keeps its row, because why we left it is the first thing a
reader asks. The record holds only the current assessment: there is no changelog and no superseding, and git and the
pull request that made the change hold the history.

Then check every record with a Decided line linking this one, and reassess any whose line no longer holds.

- Two records found to answer one question are merged into one, which keeps one of their numbers. Links to the other
  are repointed and its index row removed.
- One record found to answer two is split, and the new question takes the next number.
- A record whose question no longer applies is deleted, with its index row and its links.
- A false line the decision does not rest on, such as a link or a format detail, is corrected in place, keeping the
  Assessed date.

## How an agent uses a record

Follow the decision. If a Holds while line is false or a new option has appeared, say which, propose a reassessment,
and keep following the decision until the person agrees to one.
