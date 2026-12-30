import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { join } from 'node:path';

const script = join(import.meta.dirname, 'answer-a-canary.mjs');

const answer = (tool_name: string, tool_input: Record<string, unknown>): string => {
  const input = JSON.stringify({ hook_event_name: 'PreToolUse', cwd: '/repo', tool_name, tool_input });
  const run = spawnSync(process.execPath, [script], { encoding: 'utf8', input });
  assert.equal(run.stderr, '');
  assert.equal(run.status, 0);
  return run.stdout;
};

const edit = (file_path: string) => answer('Edit', { file_path, old_string: 'a', new_string: 'b' });
const write = (file_path: string) => answer('Write', { file_path, content: 'text' });
const bash = (command: string) => answer('Bash', { command, description: 'Write a file' });

const denied = {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: "hook-probe's command hook fired: it denies any call that names hook-probe-deny.",
  },
};

const asked = {
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'ask',
    permissionDecisionReason: "hook-probe's command hook fired: it asks about any call that names hook-probe-ask.",
  },
};

describe('answer-a-canary', () => {
  it('denies a call that names hook-probe-deny', () => {
    assert.deepEqual(JSON.parse(edit('/repo/hook-probe-deny.txt')), denied);
    assert.deepEqual(JSON.parse(write('/repo/hook-probe-deny.txt')), denied);
    assert.deepEqual(JSON.parse(bash('echo text > hook-probe-deny.txt')), denied);
  });

  it('asks about a call that names hook-probe-ask', () => {
    assert.deepEqual(JSON.parse(edit('/repo/hook-probe-ask.txt')), asked);
    assert.deepEqual(JSON.parse(write('/repo/hook-probe-ask.txt')), asked);
    assert.deepEqual(JSON.parse(bash('echo text > hook-probe-ask.txt')), asked);
  });

  it('denies a command that names both', () => {
    assert.deepEqual(JSON.parse(bash('cp hook-probe-ask.txt hook-probe-deny.txt')), denied);
  });

  it('says nothing about any other call', () => {
    assert.equal(edit('/repo/notes.txt'), '');
    assert.equal(write('/repo/notes.txt'), '');
    assert.equal(bash('echo text > notes.txt'), '');
    assert.equal(write('/repo/hook-probe-agent-write.txt'), '');
    assert.equal(edit('/repo/hook-probe-agent-edit.txt'), '');
  });

  it('says nothing about a canary named only in the text being written', () => {
    assert.equal(answer('Write', { file_path: '/repo/notes.txt', content: 'hook-probe-deny' }), '');
    assert.equal(answer('Edit', { file_path: '/repo/notes.txt', old_string: 'a', new_string: 'hook-probe-ask' }), '');
  });
});
