import { readFileSync } from 'node:fs';
import { gateFor } from './lib/warp-gate.mjs';

const decide = gateFor({
  reviewer: 'dev-skills:warp-reviewer',
  startedWith: 'without choosing its model',
  editedWith: 'the Edit or Write tool',
});

const { hookSpecificOutput } = decide(JSON.parse(readFileSync(0, 'utf8'))) ?? {};
if (hookSpecificOutput) console.log(JSON.stringify({ hookSpecificOutput }));
