import { readFileSync } from 'node:fs';

const canaries = [
  { name: 'hook-probe-deny', permissionDecision: 'deny', does: 'denies' },
  { name: 'hook-probe-ask', permissionDecision: 'ask', does: 'asks about' },
];

const { tool_input } = JSON.parse(readFileSync(0, 'utf8'));
const target = tool_input.file_path ?? tool_input.command ?? '';
const canary = canaries.find(({ name }) => target.includes(name));

if (canary) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: canary.permissionDecision,
        permissionDecisionReason: `hook-probe's command hook fired: it ${canary.does} any call that names ${canary.name}.`,
      },
    }),
  );
}
