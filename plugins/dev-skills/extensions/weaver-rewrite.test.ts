import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import weaverRewrite, { type Extension, partsOf, plan } from './weaver-rewrite.ts';

const project = (weaver = true): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'weaver-rewrite-')));
  mkdirSync(join(dir, 'src/lib'), { recursive: true });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(join(dir, 'src/a.ts'), 'export const a = 1;\n');
  writeFileSync(join(dir, 'src/b.ts'), "import { a } from './a';\n");
  writeFileSync(join(dir, 'src/lib/c.ts'), 'export const c = 1;\n');
  writeFileSync(join(dir, 'docs/x.md'), '# x\n');
  if (weaver) {
    mkdirSync(join(dir, 'node_modules/.bin'), { recursive: true });
    writeFileSync(join(dir, 'node_modules/.bin/weaver'), '#!/bin/sh\n');
    chmodSync(join(dir, 'node_modules/.bin/weaver'), 0o755);
  }
  return dir;
};

const weaverCall = (dir: string, operation: string, params: Record<string, string>): string =>
  `'${dir}/node_modules/.bin/weaver' ${operation} '${JSON.stringify(params)}' --workspace '${dir}'`;

describe('partsOf', () => {
  it('splits on top-level && ; and newlines, not inside quotes or subshells', () => {
    assert.deepEqual(
      partsOf("cd x && git mv 'a && b.ts' c.ts; echo \"; \" (a && b)\nls").map((part) => part.text),
      ['cd x ', " git mv 'a && b.ts' c.ts", ' echo "; " (a && b)', 'ls'],
    );
  });
  it('declines a heredoc', () => {
    assert.equal(partsOf("cat <<'EOF'\nmv a.ts b.ts\nEOF"), undefined);
  });
});

describe('plan', () => {
  it('swaps a git mv of a TS file for weaver move-file', () => {
    const dir = project();
    const planned = plan('git mv src/a.ts src/lib/a.ts', dir);
    assert.equal(planned.command, weaverCall(dir, 'move-file', { oldPath: `${dir}/src/a.ts`, newPath: `${dir}/src/lib/a.ts` }));
    assert.deepEqual(planned.passes, []);
  });

  it('moves into an existing directory, and several sources at once', () => {
    const dir = project();
    const planned = plan('mv src/a.ts src/b.ts docs', dir);
    assert.equal(
      planned.command,
      `${weaverCall(dir, 'move-file', { oldPath: `${dir}/src/a.ts`, newPath: `${dir}/docs/a.ts` })} && ${weaverCall(dir, 'move-file', { oldPath: `${dir}/src/b.ts`, newPath: `${dir}/docs/b.ts` })}`,
    );
  });

  it('swaps a directory move for move-directory when it holds code', () => {
    const dir = project();
    assert.equal(plan('git mv src/lib src/util', dir).command, weaverCall(dir, 'move-directory', { oldPath: `${dir}/src/lib`, newPath: `${dir}/src/util` }));
    assert.deepEqual(plan('git mv docs notes', dir).passes, [{ verb: 'git mv', reason: 'not-ts-js' }]);
  });

  it('swaps each file of an rm / git rm for delete-file', () => {
    const dir = project();
    assert.equal(
      plan('git rm -q src/a.ts src/lib/c.ts', dir).command,
      `${weaverCall(dir, 'delete-file', { file: `${dir}/src/a.ts` })} && ${weaverCall(dir, 'delete-file', { file: `${dir}/src/lib/c.ts` })}`,
    );
    assert.equal(plan('rm -f src/a.ts', dir).command, weaverCall(dir, 'delete-file', { file: `${dir}/src/a.ts` }));
  });

  it('swaps only the move in a chain, following its cd, and keeps every other part as written', () => {
    const dir = project();
    const planned = plan(`cd ${dir}/src && git mv a.ts lib/a.ts && git status --short | head`, '/');
    assert.equal(
      planned.command,
      `cd ${dir}/src && ${weaverCall(dir, 'move-file', { oldPath: `${dir}/src/a.ts`, newPath: `${dir}/src/lib/a.ts` })} && git status --short | head`,
    );
  });

  it('passes through what it cannot map exactly, with the reason', () => {
    const dir = project();
    const cases: [string, string][] = [
      ['mv src/*.ts docs', 'not-plain'],
      ['mv -f src/a.ts src/lib/c.ts', 'flag -f'],
      ['mv src/a.ts src/lib/c.ts', 'destination-exists'],
      ['mv src/a.ts src/a.txt', 'not-ts-js'],
      ['mv src/gone.ts src/x.ts', 'source-missing'],
      ['rm -rf src/lib', 'flag -rf'],
      ['rm docs/x.md', 'not-ts-js'],
      ['git rm --cached src/a.ts', 'flag --cached'],
      ['git mv src/a.ts src/x.ts 2>/dev/null || mv src/a.ts src/x.ts', 'not-plain'],
      [`mv src/a.ts ${tmpdir()}/a.ts`, 'outside-workspace'],
      ['FOO=1 mv src/a.ts src/x.ts', 'env-assignment'],
    ];
    for (const [line, reason] of cases) {
      const planned = plan(line, dir);
      assert.equal(planned.command, line, line);
      assert.equal(planned.passes[0]?.reason, reason, line);
    }
  });

  it('hands weaver real paths when the project is reached through a link, as /tmp is on macOS', () => {
    const dir = project();
    const link = `${dir}-link`;
    symlinkSync(dir, link);
    assert.equal(
      plan('git mv src/a.ts src/lib/a.ts', link).command,
      weaverCall(dir, 'move-file', { oldPath: `${dir}/src/a.ts`, newPath: `${dir}/src/lib/a.ts` }),
    );
  });

  it('passes through when the project has no weaver', () => {
    const dir = project(false);
    assert.deepEqual(plan('git mv src/a.ts src/x.ts', dir).passes, [{ verb: 'git mv', reason: 'no-weaver-in-project' }]);
  });

  it('records nothing for a command with no move or delete', () => {
    const planned = plan('ls -la && git status', '/');
    assert.deepEqual(planned, { command: 'ls -la && git status', swaps: [], passes: [] });
  });
});

type Handler = (event: Record<string, unknown>, context: { cwd: string }) => unknown;

describe('the extension', () => {
  const load = () => {
    const handlers: Record<string, Handler> = {};
    const pi = { on: (event: string, next: Handler) => (handlers[event] = next) } as unknown as Extension;
    weaverRewrite(pi);
    return handlers as { tool_call: Handler; tool_result: Handler };
  };

  it('rewrites the input, notes it in the past tense, logs it, and lets a retry after an error through', () => {
    const dir = project();
    process.env.WEAVER_REWRITE_LOG = join(dir, 'log.jsonl');
    const { tool_call, tool_result } = load();
    const input = { command: 'git mv src/a.ts src/lib/a.ts', timeout: 30 };

    const first = tool_call({ toolName: 'bash', toolCallId: '1', input }, { cwd: dir }) as { input: { command: string; timeout: number } };
    assert.match(first.input.command, /weaver' move-file/);
    assert.equal(first.input.timeout, 30);
    const said = tool_result({ toolName: 'bash', toolCallId: '1', isError: false, input: first.input }, { cwd: dir }) as { additionalContext: string };
    assert.match(said.additionalContext, /^Ran `git mv` as `weaver move-file`, which also rewrites the imports/);
    assert.match(said.additionalContext, /does not stage/);

    tool_call({ toolName: 'bash', toolCallId: '2', input }, { cwd: dir });
    const failed = tool_result({ toolName: 'bash', toolCallId: '2', isError: true, input }, { cwd: dir }) as { additionalContext: string };
    assert.match(failed.additionalContext, /runs it as written/);
    assert.equal(tool_call({ toolName: 'bash', toolCallId: '3', input }, { cwd: dir }), undefined);

    const log = readFileSync(join(dir, 'log.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(log.length, 5);
    assert.deepEqual(log[4].passes, [{ verb: 'git mv', reason: 'retry-after-weaver-error' }]);
  });

  it('ignores other tools and plain bash', () => {
    const { tool_call } = load();
    assert.equal(tool_call({ toolName: 'read', input: { path: 'x' } }, { cwd: '/' }), undefined);
    assert.equal(tool_call({ toolName: 'bash', input: { command: 'ls' } }, { cwd: '/' }), undefined);
  });
});
