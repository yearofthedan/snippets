import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blocksIn, type Row, report, settle } from './blocks-to-rewrites.ts';

const ADD = 'Adding a dependency goes through `./do add`, which audits what the resolution brings in before anything is installed.';
const NPX = 'Running a package for one go is not audited. A tool worth having is a dependency added with `./do add`.';

const call = (id: string, command: string, output = 10) =>
  JSON.stringify({
    type: 'message',
    message: {
      role: 'assistant',
      content: [{ type: 'toolCall', id, name: 'bash', arguments: { command } }],
      usage: { output, totalTokens: 1000 },
    },
  });
const result = (id: string, text: string, blocked: boolean) =>
  JSON.stringify({
    type: 'message',
    timestamp: '2026-01-01T00:00:00.000Z',
    message: {
      role: 'toolResult',
      toolCallId: id,
      toolName: 'bash',
      isError: blocked,
      details: blocked ? {} : { exitCode: 0 },
      content: [{ type: 'text', text }],
    },
  });
const session = (...lines: string[]) => lines.join('\n');

describe('blocksIn', () => {
  it('measures the loop to the first unblocked call and to the call the reason named', () => {
    const { rows } = blocksIn(
      session(
        call('a', 'pnpm add left-pad', 5),
        result('a', ADD, true),
        call('b', 'ls', 20),
        result('b', 'x', false),
        call('c', './do add left-pad', 30),
        result('c', 'ok', false),
      ),
      's.jsonl',
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].ext, 'refuse-a-direct-add');
    assert.equal(rows[0].verdict, 'redirect');
    assert.deepEqual(rows[0].toResolution, { turns: 2, out: 50, ctx: 2000 });
    assert.deepEqual(rows[0].toUnblocked, { turns: 1, out: 20, ctx: 1000 });
  });

  it('calls ./do add with the packages carried over a rewrite', () => {
    const { rows } = blocksIn(
      session(call('a', 'pnpm add -D left-pad', 5), result('a', ADD, true), call('b', './do add -D left-pad'), result('b', 'ok', false)),
      's.jsonl',
    );
    assert.equal(rows[0].verdict, 'rewrite');
  });

  it('leaves a one-off run turned into a dependency a redirect, since the rewrite would decide for the agent', () => {
    const { rows } = blocksIn(
      session(call('a', 'npx cowsay hi'), result('a', NPX, true), call('b', './do add cowsay'), result('b', 'ok', false)),
      's.jsonl',
    );
    assert.equal(rows[0].verdict, 'redirect');
  });

  it('counts the same command sent again as failed, with a retry', () => {
    const { rows } = blocksIn(
      session(call('a', 'pnpm install'), result('a', ADD, true), call('b', 'pnpm install'), result('b', ADD, true), call('c', 'ls'), result('c', 'x', false)),
      's.jsonl',
    );
    assert.equal(rows.length, 2);
    assert.equal(rows[0].verdict, 'failed');
    assert.equal(rows[0].retries, 1);
    assert.equal(rows[0].toResolution, null);
  });

  it('ignores a command that ran and failed, and a result that only quotes the refusal', () => {
    const failedRun = JSON.stringify({
      type: 'message',
      message: { role: 'toolResult', toolCallId: 'b', isError: true, details: { exitCode: 1 }, content: [{ type: 'text', text: ADD }] },
    });
    const { rows, other } = blocksIn(session(call('a', 'cat hook.ts'), result('a', ADD, false), call('b', 'false'), failedRun), 's.jsonl');
    assert.equal(rows.length, 0);
    assert.equal(other.size, 0);
  });
});

describe('report', () => {
  const row = (key: string, verdict: Row['verdict']): Row => ({
    key,
    session: 's',
    ts: 't',
    ext: 'refuse-a-direct-add',
    reason: ADD,
    cwd: '',
    args: {},
    call: { tool: 'bash', command: 'pnpm add x' },
    next: [{ tool: 'bash', command: './do add x', outcome: 'ok' }],
    retries: 0,
    toUnblocked: { turns: 1, out: 7, ctx: 70 },
    toResolution: { turns: 1, out: 7, ctx: 70 },
    verdict,
    why: '',
  });

  it('takes a model verdict for an unclear row and for no other', () => {
    const text = report([row('a', 'unclear'), row('b', 'failed')], new Map([['a', 'rewrite'], ['b', 'rewrite']]));
    assert.match(text, /\| Total \| 2 \| 1 \| 0 \| 1 \| 0 \| 0 \|/);
  });
});

describe('settle', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'settle-'));
  const row = (ext: string, command: string): Row => ({
    key: 'k',
    session: 's',
    ts: 't',
    ext,
    reason: ADD,
    cwd: scratch,
    args: { command },
    call: { tool: 'bash', command },
    next: [],
    retries: 0,
    toUnblocked: null,
    toResolution: null,
    verdict: 'failed',
    why: '',
  });

  it('marks a block wrong when today’s extension lets the call through once a leading cd is followed', async () => {
    const settled = await settle(row('refuse-a-direct-add', `cd ${scratch} && pnpm add x`));
    assert.equal(settled.verdict, 'wrong');
  });

  it('leaves a row alone when no replay exists for its extension', async () => {
    const settled = await settle(row('ask-before-an-architecture-change', 'pnpm add x'));
    assert.equal(settled.verdict, 'failed');
  });
});
