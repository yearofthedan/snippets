# Using dev-skills from Claude Code

**Audience:** a Claude Code session told to follow this page, in any repository.
**Purpose:** how to apply this plugin's rules, reviews and subagents in Claude Code.

The plugin is written for another coding agent, [OMP](https://github.com/can1357/oh-my-pi), which loads `rules/` into
every session. Claude Code doesn't load a plugin's rules, so you read them yourself.

Paths are relative to this page's folder. Read the files from `main` of `yearofthedan/snippets` each session.

## Before writing code or docs

Read every file in [`rules/`](rules) except `comments-tripwire.md` and `comments-ending.md`, which only OMP can fire. They apply for the whole
session. A rule marked `agents: [main]` does not apply to a subagent.

Then look in the `.omp/rules/` folder of the repository you are changing. A file there replaces the plugin rule of the
same name. Any other file applies as its frontmatter says: always, or to edits of the paths in `globs`.

Before creating or restructuring a doc page, also read [`writing-docs`](skills/writing-docs/SKILL.md).

## Before the work lands

Do this before commits go to `main` by any route, and before you open or update a pull request.

1. Commit the change. Where it adds or edits a claim about the code, in a doc page or a comment, check
   that claim against the code. Where it changes a doc page, start a subagent to review the pages, unless they have had a prose review, as
   [`implement`](skills/implement/SKILL.md) gives each block. Have it read this page and follow
   [`agents/prose-reviewer.md`](agents/prose-reviewer.md). Give it `<range> -- <pages>` and the repository's directory,
   and don't tell it what to look for.
2. If the range changes a `warp.yaml` that `warp-reviewer` hasn't checked, have a subagent read this page and follow
   [`agents/warp-reviewer.md`](agents/warp-reviewer.md), with the range and the directory.
3. Answer the prose review's questions by reading the code. Fix what matters and commit, with no second prose review,
   then push. Tell the user what `warp-reviewer` refused and what you did about it. Each rule it lists under **Builder decides** is the user's to decide before the change reaches `main`.
4. If there is a pull request, check its title and description against [`writing`](rules/writing.md) and
   [`durable-writing`](rules/durable-writing.md) yourself.

Where you can't start a subagent, follow `prose-reviewer.md` and `warp-reviewer.md` yourself, where steps 1 and 2
call for them.

## Subagents

A completion notice is not proof that a subagent finished: it also comes when the agent stops to wait on a background job that will never wake it. Before acting on its work, check that it is no longer running, and stop it once you have taken the work over, so it can't write to the tree mid-commit.

## Reading OMP's notation

| In a file | In Claude Code |
| --- | --- |
| `rule://<name>` | Read `rules/<name>.md` |
| `skill://<name>` | Read `skills/<name>/SKILL.md` |
| `model: "@slow"` | OMP's role for deep reasoning: run the subagent on the session's own model, not a smaller one |
| `tools: Read, Grep, Glob, Bash` | The subagent reads and runs commands, and edits nothing |
