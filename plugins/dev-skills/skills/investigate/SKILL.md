---
name: investigate
description: Use when a bug's root cause is not yet confirmed — a failing test, a flake, a crash, or wrong output. Triggers before a fix exists, when the question is "what is actually causing this?"
---

# Investigating a bug

Find a *confirmed* root cause for a bug, without designing or building the fix, which `implement` does.
Output: the bug's record in the project's queue (an issue, a queue entry, wherever the project tracks bugs), rewritten
to hold a recorded reproduction and a root cause backed by evidence.

## Principles

1. **Reproduce the exact bug before claiming a cause.** "Red" means the same failure *mechanism* the report describes,
   not the same test going red for some other reason. A target that fails a different way is a new observation: it
   goes in neither this bug's cause nor its confirmation. For a flake or race, one green run proves nothing; loop the
   real trigger until you have seen the exact failure. Reproduce on the real path (the real project, its real
   dependencies and config), not a simplified copy, which can pass where the real one fails.
2. **A mechanism is evidence for a theory, not a cause.** Seeing *what* happens (a trail, a log line, the failing step)
   shows the mechanism. Attributing it to a cause stays a theory until an experiment isolates it: change the one thing
   you suspect and show the red move. Until then write "theory", and design no fix on it. When the mechanism is hidden
   (ordering, timing, mutated state), instrument the real path until you watch it fail.
3. **One hypothesis at a time.** State it, run the observation that confirms or kills it, settle it, then form the
   next.
4. **Prove the harness before trusting its silence.** A reproduction that shows nothing may be a harness exercising
   nothing: a load harness applying no load, a log that never prints, code outside every path the tooling checks. An
   unverified harness gives no evidence, not negative evidence.
5. **Confirm the artifact before theorising.** When a change seems to have no effect, check that what runs is what you
   just built: resolve the command (`which`, the shim, `realpath` of the link), grep the built output for a string
   only the new code has, and check its timestamp. A stale build fails exactly like a broken feature.
6. **A probe of a dependency says what it does, not what its callers ask of it.** Driving a library or lower layer
   directly never shows whether the caller makes that call, with those arguments, on that path. Read the call site
   before you scope.
7. **Read every step of a sequence.** When a claim rests on before, action and after, read each step's output. A step
   that errored or exited non-zero is a finding to explain before the sequence proves anything.
8. **Once the cause is known, read the exact source** and stop probing symptoms.

## Steps

"Do not proceed" lines are stops.

1. **Find the bug's record**, or add one when there is none.
2. **Reproduce** (principle 1) with the smallest command or test that fails. If the exact bug does not reproduce,
   including failing a different way, say so in the record and report it to the user. Do not proceed.
3. **Confirm the cause** (principles 2 to 8). Pin it to the responsible lines from evidence, not a story that feels
   right.
4. **Rewrite the record** with what a planner needs and nothing they would have to re-derive:
   - the reproduction: the command or test, its actual output, and the expected output. Use a value that can't pass
     by accident, such as a sentinel string, so a later run of the same command can't go green on pre-existing state;
   - the root cause, specific to the lines and grounded in what you observed, e.g. "the lockfile is written before
     the signal handler is registered (`server.ts:40` vs `:85`); the logs show the write and then no shutdown entry",
     not "the validation is wrong";
   - where the fix has more than one viable shape with different correctness or risk, each shape in one line, without
     choosing.
5. **Say what runs next**: a direct fix when it is one unambiguous edit, otherwise `implement`. Mark the record the
   way the project marks a direct fix or a planned change.
6. **Commit the record and report** to the caller what runs next. Don't build the fix.

## When the fix lands

Whoever lands the fix follows this section. The fix is checked with the literal reproduction from the record, against the real artifact. Where the fix edits a
tracked template (`.env.example`, a sample config), the untracked file read at runtime is checked too. Show the user
the reproduction's output before and after, verbatim, and ask them to confirm the reproduction is legitimate before
the bug is called fixed.

Fix the cause, not the error: a try-catch or an `ok: true` that hides a wrong result is not a fix.
