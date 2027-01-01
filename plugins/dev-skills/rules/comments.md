---
description: "Read before writing a comment in code or configuration. There is almost never a reason for one; the exceptions are `simplified:`, `workaround:` and text a tool reads."
---
# Comments

There is almost never a reason for a comment. Each reason to write one has a counter:

- **"The code isn't clear without it."** Split a module that isn't cohesive; extract smaller functions, move to a functional style or invert control where a function is too complex; rename what isn't named for what it does.
- **"It protects a behaviour or a standard from being undone."** What matters is tested, so the comment marks a missing test.
- **"It explains odd behaviour in a library or the platform."** Put the library behind an adapter and test it there; where there is no adapter, as in a shell script or a platform fact, test the behaviour.

A comment is allowed only when it starts with one of these, after the comment marker:

- `simplified: <the limit>; upgrade when <what to check>`, for a known limit of the code;
- `workaround: <the tool and version, and what it omits or gets wrong>; remove when <what to check>`, for code patching a gap or a bug in a library or the platform, with an issue link added where one exists;
- a comment a tool reads: a directive such as `@ts-expect-error` or a lint disable, or text a tool prints, such as the summary a task runner shows beside each task.

Whose code has to change for the comment to go decides between the first two: the project's own for `simplified:`, someone else's for `workaround:`. Both end with something a reader can check and answer yes or no.

A `//` or `#` comment is one line; a longer one is a `/* … */` block.

The same holds in configuration files: a comment on a setting becomes a better name, a `simplified:` or `workaround:`, or goes, since the reason for a value is in the history of the change that set it.
