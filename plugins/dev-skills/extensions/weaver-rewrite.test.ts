import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import weaverRewrite, { type Extension } from './weaver-rewrite.ts';

const FAKE_WEAVER = `#!/usr/bin/env node
const { appendFileSync, renameSync, rmSync } = require('node:fs');
const [operation, json, , workspace] = process.argv.slice(2);
const { oldPath, newPath, file } = JSON.parse(json);
if (/refused/.test(oldPath ?? file)) { console.error('weaver says no'); process.exit(1); }
if (/halfway/.test(oldPath ?? file)) { renameSync(oldPath, newPath); process.exit(1); }
appendFileSync(workspace + '/calls.txt', operation + '\\n');
if (file) rmSync(file); else renameSync(oldPath, newPath);
console.log(JSON.stringify({ status: 'success' }));
`;

const project = (weaver = true): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'weaver-rewrite-')));
  for (const folder of ['src/lib', 'docs', 'node_modules/.bin']) mkdirSync(join(dir, folder), { recursive: true });
  for (const file of ['src/a.ts', 'src/b c.ts', 'src/refused.ts', 'src/halfway.ts', 'src/lib/c.ts', 'docs/x.md'])
    writeFileSync(join(dir, file), `${file}\n`);
  writeFileSync(join(dir, '.gitignore'), 'node_modules\ncalls.txt\n');
  if (weaver) {
    writeFileSync(join(dir, 'node_modules/.bin/weaver'), FAKE_WEAVER);
    chmodSync(join(dir, 'node_modules/.bin/weaver'), 0o755);
  }
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  return dir;
};

type Handler = (event: Record<string, unknown>) => unknown;
type Said = { content: { text: string }[]; additionalContext: string } | undefined;

const load = () => {
  const handlers: Record<string, Handler> = {};
  weaverRewrite({ on: (event: string, next: Handler) => (handlers[event] = next) } as unknown as Extension);
  return handlers as { tool_call: Handler; tool_result: Handler };
};

const bash = (command: string, dir: string, after = '') => {
  const { tool_call, tool_result } = load();
  const called = tool_call({ toolName: 'bash', toolCallId: '1', input: { command, timeout: 30 } }) as { input: { command: string } };
  const env = { ...process.env, PI_TOOL_CALL_ID: '1', WEAVER_REWRITE_LOG: join(dir, '../weaver-test.log') };
  const { status, stdout, stderr } = spawnSync('bash', ['-c', `${called.input.command}${after}`], { cwd: dir, env, encoding: 'utf8' });
  const said = tool_result({ toolName: 'bash', toolCallId: '1', content: [{ type: 'text', text: stdout }] }) as Said;
  const calls = existsSync(join(dir, 'calls.txt')) ? readFileSync(join(dir, 'calls.txt'), 'utf8').trim().split('\n') : [];
  return { status, stdout, stderr, said, calls, has: (path: string) => existsSync(join(dir, path)) };
};

const staged = (dir: string): string =>
  execFileSync('git', ['-C', dir, 'diff', '--cached', '--name-status', '-M'], { encoding: 'utf8' }).trim();

describe('a move or delete of code goes through weaver', () => {
  for (const [command, calls, gone, made] of [
    ['mv src/a.ts src/z.ts', ['move-file'], 'src/a.ts', 'src/z.ts'],
    ['T=src; mv "$T"/a.ts "$T"/z.ts', ['move-file'], 'src/a.ts', 'src/z.ts'],
    ['mv src/[ab]*.ts docs', ['move-file', 'move-file'], 'src/b c.ts', 'docs/b c.ts'],
    ['for f in src/a.ts; do mv "$f" "${f%.ts}.test.ts"; done', ['move-file'], 'src/a.ts', 'src/a.test.ts'],
    ["cat > note.txt <<'EOF'\nmv inside a note\nEOF\nmv src/a.ts src/z.ts", ['move-file'], 'src/a.ts', 'src/z.ts'],
    ['D=src; cd "$D" && git mv a.ts lib/a.ts', ['move-file'], 'src/a.ts', 'src/lib/a.ts'],
    ['D=src; git -C "$D" mv a.ts z.ts', ['move-file'], 'src/a.ts', 'src/z.ts'],
    ['git mv src/lib src/util', ['move-directory'], 'src/lib/c.ts', 'src/util/c.ts'],
    ['git mv src/a.ts src/z.ts 2>/dev/null || mv src/a.ts src/z.ts', ['move-file'], 'src/a.ts', 'src/z.ts'],
    ['rm -f src/a.ts', ['delete-file'], 'src/a.ts', undefined],
    ['git rm -q src/a.ts src/lib/c.ts', ['delete-file', 'delete-file'], 'src/lib/c.ts', undefined],
  ] as [string, string[], string, string | undefined][]) {
    it(command, () => {
      const result = bash(command, project());
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.calls, calls);
      assert.equal(result.has(gone), false);
      if (made !== undefined) assert.equal(result.has(made), true);
      assert.equal(result.stdout, '');
    });
  }

  it('tells the agent what ran, and shows what weaver printed beside the output', () => {
    const { said } = bash('echo before; mv src/a.ts src/z.ts', project());
    assert.equal(said?.content[0]?.text, 'before\n');
    assert.match(said?.content[1]?.text ?? '', /"status":"success"/);
    assert.match(said?.additionalContext ?? '', /^Ran `mv` as `weaver move-file`, which also rewrites the imports/);
  });

  it('stages what git mv and git rm would, and no more', () => {
    const dir = project();
    writeFileSync(join(dir, 'src/a.ts'), 'src/a.ts\nedited, not staged\n');
    bash('cd src && git mv a.ts z.ts && git mv lib util && git rm -q "b c.ts"', dir);
    assert.deepEqual(staged(dir).split('\n').sort(), [
      'D\tsrc/b c.ts',
      'R100\tsrc/a.ts\tsrc/z.ts',
      'R100\tsrc/lib/c.ts\tsrc/util/c.ts',
    ]);
    assert.match(readFileSync(join(dir, 'src/z.ts'), 'utf8'), /edited/);
  });

  it('still moves the file once the call has returned and its report is gone', () => {
    const { status, calls, has } = bash('rm -rf "$(dirname "$__weaver_report")"; mv src/a.ts src/z.ts', project());
    assert.deepEqual([status, calls, has('src/z.ts')], [0, ['move-file'], true]);
  });
});

describe('everything else runs as the shell would run it', () => {
  for (const [command, gone] of [
    ['mv docs/x.md docs/y.md', 'docs/x.md'],
    ['mv -f src/a.ts src/lib/c.ts', 'src/a.ts'],
    ['mv src/a.ts src/lib/c.ts', 'src/a.ts'],
    ['mv src/a.ts src/a.txt', 'src/a.ts'],
    ['rm -rf src/lib', 'src/lib'],
    ['git rm -q --cached src/a.ts && git ls-files --error-unmatch docs/x.md', ''],
  ]) {
    it(`${command}, without weaver`, () => {
      const result = bash(command as string, project());
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.calls, []);
      if (gone !== '') assert.equal(result.has(gone as string), false);
      assert.equal(result.said, undefined);
    });
  }

  for (const command of [
    'mv src/gone.ts src/z.ts',
    'mv src/a.ts src/nowhere/a.ts',
    'git mv src/new.ts src/z.ts',
    'git rm src/a.ts',
  ]) {
    it(`${command} fails as it would without the functions`, () => {
      const dir = project();
      writeFileSync(join(dir, 'src/new.ts'), 'untracked\n');
      writeFileSync(join(dir, 'src/a.ts'), 'edited, not committed\n');
      const plain = spawnSync('bash', ['-c', command], { cwd: dir, encoding: 'utf8' });
      const result = bash(command, dir);
      assert.notEqual(result.status, 0);
      assert.equal(result.status, plain.status);
      assert.equal(result.stderr.replace(/^.*?mv: /, 'mv: '), plain.stderr.replace(/^.*?mv: /, 'mv: '));
      assert.equal(result.has('src/a.ts'), true);
      assert.deepEqual(result.calls, []);
    });
  }

  it('deletes a link, not the file it points at', () => {
    const dir = project();
    symlinkSync('a.ts', join(dir, 'src/link.ts'));
    const { has } = bash('rm src/link.ts', dir);
    assert.deepEqual([has('src/link.ts'), has('src/a.ts')], [false, true]);
  });

  it('moves the file when the project has no weaver', () => {
    assert.equal(bash('mv src/a.ts src/z.ts', project(false)).has('src/z.ts'), true);
  });

  it('moves the file when node cannot run the script, under set -e too', () => {
    const dir = project();
    writeFileSync(join(dir, 'node'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(dir, 'node'), 0o755);
    const { status, has } = bash('PATH=$PWD:$PATH; set -e; mv src/a.ts src/z.ts; mv docs/x.md docs/y.md', dir);
    assert.deepEqual([status, has('src/z.ts'), has('docs/y.md')], [0, true, true]);
  });

  it('moves the file when weaver refuses, and says the imports were not fixed', () => {
    const { status, has, said } = bash('mv src/refused.ts src/a.ts docs', project());
    assert.deepEqual([status, has('docs/refused.ts'), has('docs/a.ts')], [0, true, true]);
    assert.match(said?.additionalContext ?? '', /imports were not fixed/);
    assert.match(said?.content[1]?.text ?? '', /weaver says no/);
  });

  it('fails when weaver stops halfway', () => {
    assert.equal(bash('mv src/halfway.ts src/z.ts', project()).status, 1);
  });

  it('leaves stdin to the command that reads it', () => {
    const { stdout } = bash('printf "one\\ntwo\\n" | while read -r line; do mv src/a.ts src/z.ts 2>/dev/null; echo "$line"; done', project());
    assert.equal(stdout, 'one\ntwo\n');
  });
});

describe('the functions last for one call', () => {
  it('runs a later call without weaver, and removes them', () => {
    const { calls, has, stdout } = bash(':  mv', project(), '\nPI_TOOL_CALL_ID=2\nmv src/a.ts src/z.ts\ntype -t mv git');
    assert.deepEqual([calls, has('src/z.ts'), stdout], [[], true, 'file\nfile\n']);
  });

  it('leaves other tools and commands with no mv or rm alone', () => {
    const { tool_call } = load();
    assert.equal(tool_call({ toolName: 'read', toolCallId: '1', input: { path: 'mv' } }), undefined);
    assert.equal(tool_call({ toolName: 'bash', toolCallId: '1', input: { command: 'git status' } }), undefined);
  });
});
