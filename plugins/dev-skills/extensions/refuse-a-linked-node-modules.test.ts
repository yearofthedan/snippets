import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { bashCalls } from './fixtures/bash-calls.ts';
import refuseALinkedNodeModules from './refuse-a-linked-node-modules.ts';

const { handler, refused, reasonFor } = bashCalls(refuseALinkedNodeModules);

describe("a link to another checkout's node_modules", () => {
  for (const command of [
    'git worktree add ../probe-aria HEAD >/dev/null 2>&1; cd ../probe-aria && ln -s ../aria-tree-nodes/node_modules node_modules && ls',
    'ln -s /work/node_modules /tmp/reb/node_modules',
    "cat > /tmp/needed.sh <<'EOF'\nS=/tmp/weaver-probe; mkdir $S\ngit archive HEAD | tar -x -C $S; ln -s /work/node_modules $S/node_modules; cd $S\nEOF\nsh /tmp/needed.sh",
    'ln -sfn "$PWD/node_modules" /tmp/probe/node_modules',
    'ln -s "$(git rev-parse --show-toplevel)/node_modules" /tmp/probe/node_modules',
    'ln -s "$root"/node_modules/ /tmp/probe/',
    'ln -s -f node_modules /tmp/probe/node_modules',
    'for d in a b; do ln -s /work/node_modules $d/node_modules; done',
    '(ln -s /work/node_modules /tmp/probe/node_modules)',
  ]) {
    it(`refuses ${command}`, () => {
      assert.equal(refused(command, '/tmp'), true);
    });
  }

  it('says to install instead', () => {
    assert.ok(reasonFor('ln -s /work/node_modules node_modules', '/tmp').includes('pnpm install'));
  });
});

describe('a command that links no node_modules', () => {
  for (const command of [
    'pnpm install --frozen-lockfile',
    'ls -la node_modules',
    'rsync -a --exclude node_modules ./ /tmp/probe/ && ln -s /work/dist /tmp/probe/dist',
    'ln -s /work/node_modules/.bin/vp node_modules/.bin/vp',
    'ln -s /work/my_node_modules /tmp/probe/modules',
    "cat >> notes.md <<'EOF'\n- I made the probe with `ln -s /work/node_modules $S/node_modules`.\nEOF",
    'rg -n "ln -s /work/node_modules" notes.md',
    'git commit -m "refuse ln -s /work/node_modules"',
  ]) {
    it(`passes ${command}`, () => {
      assert.equal(refused(command, '/tmp'), false);
    });
  }

  it('leaves tools other than bash alone', () => {
    assert.equal(
      handler()({ toolName: 'read', input: { command: 'ln -s /work/node_modules node_modules' } }, { cwd: '/tmp' }),
      undefined,
    );
  });
});
