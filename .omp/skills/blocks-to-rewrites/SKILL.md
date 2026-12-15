---
name: blocks-to-rewrites
description: Find blocked tool calls in past omp sessions where the block could have been a rewrite plus a note instead. Use when an extension that refuses a bash call is added or reworded, or when asked what the refusals cost.
---

# Blocks to rewrites

A block costs the agent a loop: it reads the refusal and sends the corrected call. Where that call is a mechanical mapping of the blocked one (`pnpm add x` → `./do add x`), the extension can rewrite the command and advise in the output. Where the rewrite would decide for the agent (`npx tool` → `./do add tool` turns a one-off run into a dependency), it stays a block.

**The rule:** rewrite when a sensible agent that knew the rule would have typed the rewritten command itself.

## Run it

From this directory, for one project's sessions (nested subagent transcripts are read too):

```sh
node blocks-to-rewrites.ts extract ~/.omp/agent/sessions/<project> > /tmp/rows.jsonl
node blocks-to-rewrites.ts report /tmp/rows.jsonl
```

Sessions from before the extensions last changed ran older code, so cut `rows.jsonl` to sessions from that date on before reading the report.

`extract` writes one row per block, replays each one through today's add, server and main-worktree extensions, and prints on stderr the most common errors it did not match to an extension. A new refusal text there means a new entry in `RULES`.

To settle the `unclear` rows, send only those rows (not the sessions) to the judge in one `judge_batch`, asking per row whether the first call that followed carried the blocked call's arguments to the command the reason named, changed approach, or repeated the block. Keep verdicts with a confidence of 0.6 or more, write them as `{"key", "verdict"}` lines, and pass the file as the third argument of `report`.

## Read the report

- **Per extension, per refusal:** blocks, then rewrite, redirect, failed, wrong block and unclear counts. `Loop turns` is the turns from the block to the call that ran what the reason named, as a total and `(median / max)`. A long tail argues for a rewrite as strongly as a high count. `Output tokens` is what the agent generated over those loops; the context re-read figure under each table is not a price.
- **Blocks today's extension would not make:** the replay let the call through, after following the call's `cwd` and a leading `cd`. These are extension bugs or old code, not rewrite candidates. The replay uses today's git state, not the state at the time, so check an example before filing.
- **Switch to rewrite-and-advise:** refusals whose blocks were mostly `rewrite`, each with a quoted example. Check the example before changing the extension.
- **Refusals that led to failed:** the refusal text, quoted, with the call that followed. A `failed` block repeated the call, was blocked again, or never reached the named command within 15 calls: the message did not say what to do.
- `redirect` is the least checked label: it includes any next call that starts differently from the blocked one. Read a sample of raw calls before relying on it. On push and commit refusals it is by design, since the rewrite would make the agent's decision.
