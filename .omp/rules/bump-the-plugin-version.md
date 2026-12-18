---
description: Fires when an edit touches a plugin, to bump its version in the same commit
condition: '.'
scope: tool:edit, tool:write
globs: ["plugins/**", "harness/plugin/**"]
---
This edit changes a plugin. Bump `version` in that plugin's `package.json` in the same commit: the minor number for a new skill, rule or extension, the patch number for a fix. Installs report that version, so an unbumped change looks like the one before it.
