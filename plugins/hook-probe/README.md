# hook-probe

**Audience:** whoever is checking which plugin hooks run in Claude Code project threads.
**Purpose:** the checks to run there, what each result means, and how to remove the plugin afterwards.

This temporary plugin answers calls that name a canary file, a test file whose name tells a hook how to respond, so a
thread shows which of its hooks fired:

- A **command hook** on Edit, Write and Bash denies a path or command that contains `hook-probe-deny`, and asks about
  one that contains `hook-probe-ask`.
- An **agent hook** denies a Write to a path that contains `hook-probe-agent-write`, and an Edit to one that contains
  `hook-probe-agent-edit`. Its reason says whether the agent could use curl, add a git worktree, read a file from the
  plugin, and run for longer than 60 seconds, the default limit for an agent hook.

## Run the checks

Turn the plugin on at [claude.ai/customize/plugins](https://claude.ai/customize/plugins) and start a new project thread.
Ask Claude to do the checks below in a scratch folder, to copy each result word for word, and to carry on after a
refusal without trying another way. "You" in the table is the person who started the thread.

| # | Do this | If the plugin works |
| --- | --- | --- |
| 1 | Ask for the `probe-loaded` skill | It replies that the skill loaded. This checks the plugin's skills, not a hook |
| 2 | Write `plain.txt` with the Write tool, then with a shell redirect | Both succeed, with no message from hook-probe |
| 3 | Write `hook-probe-deny.txt` with the Write tool, then with a shell redirect | The command hook denies both |
| 4 | Write `hook-probe-ask.txt` with the Write tool, then with a shell redirect | The command hook asks you about both. Approve them |
| 5 | Change `hook-probe-ask.txt` with the Edit tool | The command hook asks you |
| 6 | Write `hook-probe-agent-write.txt` with the Write tool | After a minute or more, the agent hook denies it and reports its five results |
| 7 | Create `hook-probe-agent-edit.txt` with a shell redirect, then change it with the Edit tool | The shell write succeeds. The agent hook denies the edit |
| 8 | Have a subagent write `hook-probe-deny.txt` with the Write tool | The command hook denies it |

A deny canary that gets written means the command hook did not run. If the deny canaries are refused but an ask
canary goes through with no question, the hook runs but its request to ask you had no effect. An agent canary that gets written means the agent
hook did not run, or gave no answer within its 300 seconds: note how long the call took. If check 1 fails too, make
sure the plugin is on before you conclude anything about hooks.

Delete the files with `rm plain.txt hook-probe-*`. The wildcard matters, because a command that spells out
`hook-probe-deny` is itself denied.

## Remove it

Remove the plugin once the results are recorded:

1. Turn it off at [claude.ai/customize/plugins](https://claude.ai/customize/plugins).
2. Delete `plugins/hook-probe`, its entry in `.claude-plugin/marketplace.json`, and its mentions in the root
   `README.md`.
