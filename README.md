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

### [dev-skills](./plugins/dev-skills)
A plugin of development rules and skills.

Most rules load in full into every omp session. `comments` loads as one line and is read when needed, and
`comments-tripwire` and `comments-ending` fire on an edit. A repo replaces a rule with a file of the same name in its own `.omp/rules/`.
Claude Code doesn't load them, so a session there follows
[`claude-code.md`](./plugins/dev-skills/claude-code.md), which says what to read and which reviews to run.

- [`assertions`](./plugins/dev-skills/rules/assertions.md) — a claim is checked against the thing it is about, not
  a stand-in for it, before it is written down, and a guess is marked as one
- [`writing`](./plugins/dev-skills/rules/writing.md) — directness, concision and plain words in anything
  written
- [`working-with-the-user`](./plugins/dev-skills/rules/working-with-the-user.md) — presenting decisions, waiting
  for answers, handling corrections, and saying how to check handed-over work; main session only
- [`durable-writing`](./plugins/dev-skills/rules/durable-writing.md) — relevance, placement, and living docs versus
  dated records
- [`comments`](./plugins/dev-skills/rules/comments.md) — when a comment is allowed, and what replaces it otherwise
- [`comments-tripwire`](./plugins/dev-skills/rules/comments-tripwire.md) and
  [`comments-ending`](./plugins/dev-skills/rules/comments-ending.md) — catch a comment without an allowed prefix, or
  without its ending, as an edit is made
- [`start-from-what-exists`](./plugins/dev-skills/rules/start-from-what-exists.md) — find what already covers a
  test, doc, helper or rule and add only the difference, with nothing that wasn't asked for
- [`rules-in-tension`](./plugins/dev-skills/rules/rules-in-tension.md) — when two rules point different ways,
  follow what each is for, and say which gave way
- [`leave-it-better`](./plugins/dev-skills/rules/leave-it-better.md) — fix and tidy the code being worked in, skip
  what hardly anyone would hit, and say what was done

The prefixes and endings in `comments` are repeated in the patterns of `comments-tripwire` and `comments-ending`, and in
the comment checks of repos that adopt it, so change them together. A repo's check may allow different tool directives.

Skills load when a task calls for them:

- [`designing-ux`](./plugins/dev-skills/skills/designing-ux/SKILL.md) — works out and shows the user's experience:
  the job and path, every state, waiting and motion, recovery from mistakes, and the keyboard and assistive-tech path
- [`implement`](./plugins/dev-skills/skills/implement/SKILL.md) — plans a change against the warp model and builds
  it in blocks, test first, landing each as the installed `landing-a-block` skill says
- [`investigate`](./plugins/dev-skills/skills/investigate/SKILL.md) — confirms a bug's root cause from a reproduction
  and records both where the project tracks the bug, before any fix
- [`lessons`](./plugins/dev-skills/skills/lessons/SKILL.md) — captures an incident when the builder stops,
  redirects or undoes the work, a claim is shown wrong, or a refusal is stepped around, and assesses incidents into
  lessons with tripwires that stop them
- [`mutation-triage`](./plugins/dev-skills/skills/mutation-triage/SKILL.md) — classifies surviving Stryker mutants
  and removes dead branches, records noise, or writes the tests that kill them
- [`slice`](./plugins/dev-skills/skills/slice/SKILL.md) — walks one epic's demo against the app as it is today
  and proposes backlog entries for what is still missing, in demo order, for `implement` to take one at a time
- [`weighing-options`](./plugins/dev-skills/skills/weighing-options/SKILL.md) — puts options to the user on what
  each leaves behind: a vague goal pinned down one question at a time, an ask with independent pieces split first,
  a wide search before any judging, only the options that lead somewhere different, one line each
  on the consequence that decides it, and a recommendation that cites a consequence other than cost
- [`writing-adrs`](./plugins/dev-skills/skills/writing-adrs/SKILL.md) — decides whether a technical choice needs a
  record, and writes or reassesses one
- [`writing-docs`](./plugins/dev-skills/skills/writing-docs/SKILL.md) — how a doc page opens, which kind of doc
  content belongs in, and keeping a page on one subject

Agents the plugin supplies for the task tool:

- [`execution-agent`](./plugins/dev-skills/agents/execution-agent.md) — builds the code and tests for one block of
  an `implement` plan, test first, in the directory its dispatch names, and commits them
- [`block-reviewer`](./plugins/dev-skills/agents/block-reviewer.md) — reviews one block of an `implement` plan for
  bugs, whether it builds what its steps promised, and its shape
- [`prose-reviewer`](./plugins/dev-skills/agents/prose-reviewer.md) — reviews the prose a git range adds or changes in files
  for what its reader can't understand or doesn't need, and the doc sections it touches for what to cut
- [`warp-reviewer`](./plugins/dev-skills/agents/warp-reviewer.md) — judges a change to `warp.yaml`, as a draft or a
  git range, and allows it or refuses it with a better shape
- [`verifier`](./plugins/dev-skills/agents/verifier.md) — checks a finished change against the plan it was built
  from, before its last block lands

Extensions run in every omp session, declared in the plugin's [`package.json`](./plugins/dev-skills/package.json):

- [`lessons`](./plugins/dev-skills/extensions/lessons.ts) — reminds the main session to capture an incident before it
  replies, and says at session start when incidents are waiting to be assessed. The record stays on the machine
- [`weigh-options-when-asked`](./plugins/dev-skills/extensions/weigh-options-when-asked.ts) — when the builder asks
  for a judgement, points the main session at `weighing-options`
- [`refuse-a-skipped-check`](./plugins/dev-skills/extensions/refuse-a-skipped-check.ts) — refuses a commit that
  skips or lacks the pre-commit hook, a push that skips the pre-push hook, and a push, commit or check task piped
  into another command, which hides its exit status. Which pushes a repo accepts is its own pre-push hook's call.
  Where `./do` has a `ready` task, `gh pr ready` goes through it.
- [`refuse-an-overwrite-of-uncommitted-work`](./plugins/dev-skills/extensions/refuse-an-overwrite-of-uncommitted-work.ts)
  — refuses a restore or checkout over uncommitted work, and names the stash that undoes it and keeps a copy
- [`refuse-a-direct-add`](./plugins/dev-skills/extensions/refuse-a-direct-add.ts) — where `./do` has an `add` task,
  refuses adding a dependency or running a package any other way
- [`refuse-a-server-in-the-shell`](./plugins/dev-skills/extensions/refuse-a-server-in-the-shell.ts) — refuses a
  shell call with no `name` that would hold the shell: one that waits for readiness, or a pty with no deadline
- [`refuse-a-linked-node-modules`](./plugins/dev-skills/extensions/refuse-a-linked-node-modules.ts) — refuses a
  link to another checkout's `node_modules`, which pnpm can reinstall through and so break the other checkout
- [`ask-before-an-architecture-change`](./plugins/dev-skills/extensions/ask-before-an-architecture-change.ts) — asks
  the builder before an edit or write of a `tsconfig.json`, and refuses it where there is nobody to ask
- [`require-a-warp-review`](./plugins/dev-skills/extensions/require-a-warp-review.ts) — has `warp-reviewer` judge each
  `write` of a `warp.yaml` before it is made: a refused one is blocked, one that loosens a rule is put to the builder,
  or blocked where there is nobody to ask, and an allowed one goes through with its report shown. Most other ways of
  changing the file are blocked and sent to `write`; the extension's `simplified:` comment lists the ones it doesn't see
- [`report-warp-findings`](./plugins/dev-skills/extensions/report-warp-findings.ts) — after each edit in a repository
  that keeps a `warp.yaml`, runs `./do warp diff` in the repository of the edited file and reports what the edit made
  new or worse, or that warp could not check it
- [`weaver-rewrite`](./plugins/dev-skills/extensions/weaver-rewrite.ts) — in a project that has weaver, runs a shell
  `mv`, `rm`, `git mv` or `git rm` of TypeScript or JavaScript through it, so the imports are fixed in the same call.
  A move or delete weaver can't take runs as written

In Claude Code the plugin runs hooks, declared in [`hooks/hooks.json`](./plugins/dev-skills/hooks/hooks.json):

- [`require-a-warp-review`](./plugins/dev-skills/extensions/require-a-warp-review.mjs) — has `warp-reviewer` judge
  each `warp.yaml` edit before it is made: a refused edit is blocked, one that loosens a rule is put to the user, and
  an allowed one goes through the normal permission flow. Common shell commands that write a `warp.yaml` are blocked

### [dev-worktree](./plugins/dev-worktree)
A plugin for a checkout that several sessions share through worktrees.

- [`landing-a-block`](./plugins/dev-worktree/skills/landing-a-block/SKILL.md) — builds each block in a worktree cut
  from `origin/main` and pushes it to `main`, then tells the builder the change is on `main`

Extensions, declared in the plugin's [`package.json`](./plugins/dev-worktree/package.json):

- [`refuse-an-edit-in-the-main-worktree`](./plugins/dev-worktree/extensions/refuse-an-edit-in-the-main-worktree.ts) —
  refuses an edit, write or shell write (a redirect, `tee`, `sd`, `sed -i`, `perl -i`) to a tracked file in the main
  worktree, which sessions share. A path after a `cd` counts from where the `cd` went.
- [`refuse-a-shared-worktree-step`](./plugins/dev-worktree/extensions/refuse-a-shared-worktree-step.ts) — refuses a
  branch switch in the main worktree and a worktree started from local `main`

### [dev-mainline](./plugins/dev-mainline)
A plugin for a checkout that holds one change.

- [`landing-a-block`](./plugins/dev-mainline/skills/landing-a-block/SKILL.md) — builds each block on the checkout's
  own branch and lands it as a commit there; where an `integrate` tool is installed, asks it to ship each block and
  then the finished change

### Installing, testing and versioning the plugins
The plugins are published from this repo's marketplace
([`.claude-plugin/marketplace.json`](./.claude-plugin/marketplace.json)).

`./do setup` installs dev-skills and dev-worktree into omp, or, where they are installed, refreshes their
marketplace and upgrades whichever is behind. `./do` alone lists the tasks. Without a clone:

```sh
curl -fsSL https://raw.githubusercontent.com/yearofthedan/snippets/main/scripts/setup | sh
```

Run it again to update. After it installs or upgrades anything, start a new omp session: hooks and extensions load
only at session start.

`npm test --prefix plugins/<plugin>` runs the tests of dev-skills or dev-worktree. Each change to a plugin bumps its
`version` in the same commit, as [`.omp/rules/bump-the-plugin-version.md`](./.omp/rules/bump-the-plugin-version.md)
says.

## Licence

[MIT](./LICENSE)
