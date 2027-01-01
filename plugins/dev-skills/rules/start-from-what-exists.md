---
alwaysApply: true
---
# Start from what exists

Before adding anything — a test, a scenario, a doc, a helper, a rule — find what already covers it, and add only the difference. An addition that restates what exists is a second copy to keep in step, and a test that restates another can fail only when the original does, so it checks nothing new.

Add no feature, option or abstraction that wasn't asked for. Before writing code, look for something that already does the job: in the repo, then the platform or standard library, then an installed dependency. Add a dependency only when it saves more than a few lines.
