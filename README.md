# snippets

A personal collection of things I make — skills, prompts, gems, and other small bits worth
keeping around. Each lives in its own folder with whatever variants make sense for it.

## Contents

### [bias-review](./bias-review)
Critically reviews a piece of web content (article, post, paper, product page) for bias,
conflicts of interest, source quality, and reliability — arming the reader to read it
critically rather than ruling on what's true.

- [`SKILL.md`](./bias-review/SKILL.md) — Claude skill (uses `web_fetch` + web search)
- [`GEM.md`](./bias-review/GEM.md) — Gemini Gem version (Google Search only)

### [agent-standards](./agent-standards)
Standards for how coding agents work, kept tool-neutral so the same file can be wired into
any host. Copy one into a repo and commit it; see the folder README for per-tool wiring.

- [`communication-standards.md`](./agent-standards/communication-standards.md) — how to talk to users, and how to write
  anything that outlives the conversation: commits, comments, docs, specs

### [omp-notes](./omp-notes)
Tools for measuring what OMP's advisor reviewers catch and cost, from the session
transcripts on this machine. The transcripts and everything extracted from them stay local.

- [`notes.py`](./omp-notes/notes.py) — a ledger of delivered advisor notes with what happened next, session
  costs, and steers and aborts per session
- [`replay.py`](./omp-notes/replay.py) — replays past reviews on another model or brief, judged against the
  original note; [`compare.py`](./omp-notes/compare.py) lines runs up side by side
- [`briefs/`](./omp-notes/briefs) — narrow reviewer briefs tested with the replay

### [harness](./harness)
Runs each agent change in its own container, with a private checkout and one revocable model token, and pushes only
what the host has verified on current `main`. `./do harness-setup` builds its images and links the `harness` launcher.

### [plugins](./plugins)
Three omp plugins, published from this repo's marketplace
([`.claude-plugin/marketplace.json`](./.claude-plugin/marketplace.json)): `dev-skills`, which every project shares, and
one of two flows that suit different kinds of project. `dev-worktree` builds each change in a worktree of its own, for
a checkout that the builder and other sessions share. `dev-mainline` builds a change on the checkout the session runs
in, for a checkout given to one change, such as a [harness](./harness) worker.

`./do setup` sets up a machine: it installs Ponytail, dev-skills and dev-worktree into omp, or, where they are
installed, refreshes their marketplaces and upgrades whichever is behind. `./do` alone lists the tasks. Without a
clone:

```sh
curl -fsSL https://raw.githubusercontent.com/yearofthedan/snippets/main/scripts/setup | sh
```

Run it again to update. After it installs or upgrades anything, start a new omp session: hooks and extensions load
only at session start.

#### [dev-skills](./plugins/dev-skills)

Rules load into every omp session. A repo replaces one with a file of the same name in its own
`.omp/rules/`.

- [`assertions`](./plugins/dev-skills/rules/assertions.md) — a claim is checked against the thing it is about, not
  a stand-in for it, before it is written down
- [`writing`](./plugins/dev-skills/rules/writing.md) — directness, concision and stated assumptions in anything
  written
- [`working-with-the-user`](./plugins/dev-skills/rules/working-with-the-user.md) — presenting decisions, waiting
  for answers, handling corrections, and saying how to check handed-over work; main session only
- [`durable-writing`](./plugins/dev-skills/rules/durable-writing.md) — relevance, placement, and living docs versus
  dated records
- [`comments`](./plugins/dev-skills/rules/comments.md) — when a comment is allowed, and what replaces it otherwise
- [`comments-tripwire`](./plugins/dev-skills/rules/comments-tripwire.md) — interrupts an edit that adds a comment
  without an allowed prefix and points the agent at `comments`
- [`start-from-what-exists`](./plugins/dev-skills/rules/start-from-what-exists.md) — find what already covers a
  test, doc, helper or rule, and add only the difference
- [`rules-in-tension`](./plugins/dev-skills/rules/rules-in-tension.md) — when two rules point different ways,
  follow what each is for, and say which gave way

`comments`' prefix list is repeated in `comments-tripwire`'s pattern and in the comment checks of repos that adopt
it. The tripwire accepts any directive or link a project might use, so a repo's check may be stricter; a prefix
added to or dropped from `comments` changes the tripwire and those checks too.

Skills load when a task calls for them:

- [`building-in-blocks`](./plugins/dev-skills/skills/building-in-blocks/SKILL.md) — the plan and block loop a flow
  skill builds with: a narrative that places each piece in the warp model, cut into blocks, each built test first,
  reviewed, and landed as the flow says
- [`designing-ux`](./plugins/dev-skills/skills/designing-ux/SKILL.md) — works out and shows the user's experience:
  the job and path, every state, waiting and motion, recovery from mistakes, and the keyboard and assistive-tech path
- [`lessons`](./plugins/dev-skills/skills/lessons/SKILL.md) — captures an incident when the builder stops,
  redirects or undoes the work, a claim is shown wrong, or a refusal is stepped around, and assesses incidents into
  lessons with tripwires that stop them
- [`mutation-triage`](./plugins/dev-skills/skills/mutation-triage/SKILL.md) — classifies surviving Stryker mutants
  and removes dead branches, records noise, or writes the tests that kill them
- [`weighing-options`](./plugins/dev-skills/skills/weighing-options/SKILL.md) — puts options to the user on what
  each leaves behind: a wide search before any judging, only the options that lead somewhere different, one line each
  on the consequence that decides it, and a recommendation that cites a consequence other than cost
- [`writing-adrs`](./plugins/dev-skills/skills/writing-adrs/SKILL.md) — decides whether a technical choice needs a
  record, and writes or reassesses one
- [`writing-docs`](./plugins/dev-skills/skills/writing-docs/SKILL.md) — how a doc page opens, which kind of doc
  content belongs in, and keeping a page on one subject

Agents the plugin supplies for the task tool:

- [`execution-agent-next`](./plugins/dev-skills/agents/execution-agent-next.md) — builds one block of a
  `building-in-blocks` plan in the checkout its dispatch names: test first, least code, acting on the edit hooks'
  findings and committing, with landing the block left to the main session

Extensions run in every omp session, declared in the plugin's [`package.json`](./plugins/dev-skills/package.json):

- [`lessons`](./plugins/dev-skills/extensions/lessons.ts) — ends each request with a `<system-reminder>` holding the
  skill's "When to capture" test, read from `skills/lessons/SKILL.md`, so the main session captures an incident before
  it replies. The reminder goes in the request only, after everything else, so the saved session never holds it and
  the cached prefix is unchanged. At session start, it says when incidents are waiting to be assessed. The record
  stays on the machine, in `lessons/` under the agent directory.
- [`refuse-a-skipped-check`](./plugins/dev-skills/extensions/refuse-a-skipped-check.ts) — refuses a restore or
  checkout over uncommitted work, a commit that skips or lacks the pre-commit hook, a push that skips the pre-push
  hook, and a push, commit or check task piped into another command, which hides its exit status. Which pushes a repo
  accepts is its own pre-push hook's call.
- [`refuse-a-direct-add`](./plugins/dev-skills/extensions/refuse-a-direct-add.ts) — where `./do` has an `add` task,
  refuses adding a dependency or running a package any other way
- [`refuse-a-server-in-the-shell`](./plugins/dev-skills/extensions/refuse-a-server-in-the-shell.ts) — refuses a
  shell call with no `name` that would hold the shell: one that waits for readiness, or a pty with no deadline
- [`refuse-an-edit-before-an-answer`](./plugins/dev-skills/extensions/refuse-an-edit-before-an-answer.ts) — when
  the builder's latest message ends in a question, refuses the main session's file edits until a reply holds text
- [`report-warp-findings`](./plugins/dev-skills/extensions/report-warp-findings.ts) — after each edit in a repository
  that keeps a `warp.yaml`, runs `./do warp diff` in the repository of the edited file and reports what the edit made
  new or worse, or that warp could not check it

#### [dev-worktree](./plugins/dev-worktree)

- [`implement`](./plugins/dev-worktree/skills/implement/SKILL.md) — takes a `ready` issue through planned slices, one
  pull request each: probe the open questions, confirm the approach, dispatch the execution agent, review, hand over
- [`implement-next`](./plugins/dev-worktree/skills/implement-next/SKILL.md) — `building-in-blocks` with each block
  built in a worktree of its own and pushed straight to `main`
- [`execution-agent`](./plugins/dev-worktree/agents/execution-agent.md) — builds one slice from its pull request's
  brief: test first, least code, the project's check, notes kept as it goes, and a stop when the brief does not hold
- [`refuse-an-edit-in-the-main-worktree`](./plugins/dev-worktree/extensions/refuse-an-edit-in-the-main-worktree.ts) —
  refuses an edit, write or shell write (a redirect, `tee`, `sd`, `sed -i`, `perl -i`, read against the directory a
  `cd` moved to) from any session to a tracked file in the main worktree, which the builder and other sessions share
- [`refuse-a-shared-worktree-step`](./plugins/dev-worktree/extensions/refuse-a-shared-worktree-step.ts) — refuses a
  branch switch in the main worktree and a worktree started from local `main`. Where `./do` has a `ready` task,
  `gh pr ready` goes through it.

Its extensions use the helpers in `extensions/lib/`, which dev-skills owns: omp installs each plugin on its own, so
dev-worktree carries a copy, and a test fails when the two differ.

#### [dev-mainline](./plugins/dev-mainline)

- [`mainline`](./plugins/dev-mainline/skills/mainline/SKILL.md) — `building-in-blocks` with every block committed
  on the checkout the session runs in, for the harness to verify and ship

`node --test 'plugins/*/extensions/*.test.ts' 'plugins/*/skills/*/*.test.ts'` runs the plugins' tests. Each change to
a plugin bumps `version` in its `package.json` in the same commit: the minor number for a new skill, rule or extension,
the patch number for a fix. [`.omp/rules/bump-the-plugin-version.md`](./.omp/rules/bump-the-plugin-version.md) reminds
an agent editing a plugin.

## Licence

[MIT](./LICENSE)
