---
description: Fires when an edit adds a `simplified:` or `workaround:` comment that doesn't say when it goes
condition: '(?m)(^|\s)(//|#)\s*(simplified: (?![^\n]*; upgrade when \S)|workaround: (?![^\n]*; remove when \S))|(^|\s)/\*+\s*(simplified: (?!(?:(?!\*/)[\s\S])*?;\s+upgrade\s+when\s)|workaround: (?!(?:(?!\*/)[\s\S])*?;\s+remove\s+when\s))'
scope: tool:edit, tool:write
globs: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.mjs", "**/*.cjs", "**/*.css", "**/*.sh", "**/*.py", "**/*.yml", "**/*.yaml", "**/*.toml", "**/*.jsonc", "**/Dockerfile", "**/Containerfile", "**/do", "**/scripts/*"]
interruptMode: never
---
You wrote a `simplified:` or `workaround:` comment without its ending. Read `rule://comments`, then end `simplified:` with `; upgrade when <what to check>` and `workaround:` with `; remove when <what to check>`. Where there is nothing to check, remove the comment.
