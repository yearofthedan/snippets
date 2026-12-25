import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { bashCalls } from './fixtures/bash-calls.ts';
import { repository } from './fixtures/repository.ts';
import refuseASkippedCheck from './refuse-a-skipped-check.ts';

const { handler, refused, reasonFor } = bashCalls(refuseASkippedCheck);

describe('a git push', () => {
  const clean = repository();

  for (const command of [
    'git push --no-verify',
    'git push --no-veri origin 73-fix-a-dodgy-restore',
    'command git push --no-verify origin main',
    'git push -u origin HEAD --no-verify 2>&1 | tail -3',
    'git -c core.hooksPath=/tmp/no-hooks push origin main',
  ]) {
    it(`refuses ${command}`, () => {
      assert.equal(refused(command, clean), true);
    });
  }

  it('says the hook is what it skips', () => {
    assert.ok(reasonFor('git push --no-verify', clean).includes('pre-push hook'));
  });

  it('names the pre-push hook a swapped hooks folder skips', () => {
    assert.ok(reasonFor('git -c core.hooksPath=/tmp/no-hooks push', clean).includes('the pre-push hook'));
  });

  for (const command of [
    'git push',
    'git push origin main',
    'git push --force',
    'git push -n origin main',
    'git push origin -- --no-verify',
    'git -c push.default=current push',
  ]) {
    it(`leaves ${command} to the repository's own hook`, () => {
      assert.equal(refused(command, clean), false);
    });
  }
});

describe('a git commit', () => {
  const clean = repository();

  for (const command of [
    'git commit --no-verify -m "72: a change"',
    'git commit -n -m "72: a change"',
    'git commit -anm "72: a change"',
    'git commit -m "72: a change" --no-verify',
    'git add -A && git commit -n -m "72: a change"',
    `git -C ${clean} commit --no-verify -m "72: a change"`,
    'git commit --no-veri -m "72: a change"',
    'git commit --no-verif -m "72: a change"',
    'DISABLE_MODEL_CHECK=1 git commit -n -m "72: a change"',
    'VP_GIT_HOOKS=0 git commit -m "72: a change"',
    'HUSKY=0 git commit -m "72: a change"',
    'env VITE_GIT_HOOKS=0 git commit -m "72: a change"',
    'git -c core.hooksPath=/tmp/fixup-hooks commit -m "72: a change"',
    'git -c core.hookspath= commit -m "72: a change"',
    `git -c user.name=a -C ${clean} -c core.hooksPath=/dev/null commit -m "72: a change"`,
  ]) {
    it(`refuses ${command}`, () => {
      assert.equal(refused(command, clean), true);
    });
  }

  it('names the checks it would skip', () => {
    assert.ok(reasonFor('git commit -n -m "72: a change"', clean).includes('./do check'));
  });

  it('names the checks a swapped hooks folder skips', () => {
    const reason = reasonFor('git -c core.hooksPath=/tmp/fixup-hooks commit -m "72: a change"', clean);
    assert.ok(reason.includes('core.hooksPath'));
    assert.ok(reason.includes('./do check'));
  });

  for (const command of [
    'git -c user.name=a commit -m "72: a change"',
    'git commit -m "72: refuse -c core.hooksPath=/tmp/none"',
    'git -c core.hooksPath=/tmp/none log --oneline',
    'git config core.hooksPath',
  ]) {
    it(`passes ${command}, which swaps no hook a commit runs`, () => {
      assert.equal(refused(command, clean), false);
    });
  }

  it('reads the hook from where core.hooksPath points, not .git/hooks', () => {
    const elsewhere = repository({ preCommit: 'missing', hooksPath: '.vite-hooks/_' });
    writeFileSync(join(elsewhere, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(elsewhere, '.git/hooks/pre-commit'), 0o755);
    assert.equal(refused('git commit -m "72: a change"', elsewhere), true);
    assert.equal(
      refused('git commit -m "72: a change"', repository({ hooksPath: '.vite-hooks/_' })),
      false,
    );
  });

  for (const [what, cwd] of [
    ['missing', repository({ preCommit: 'missing', hooksPath: '.githooks' })],
    ['not executable', repository({ preCommit: 'not executable', hooksPath: '.githooks' })],
  ] as const) {
    it(`refuses a commit where the pre-commit hook is ${what} and the repository sets hooks up`, () => {
      assert.equal(refused('git commit -m "72: a change"', cwd), true);
    });
  }

  it('passes a commit in a plain repository that uses no git hooks', () => {
    assert.equal(refused('git commit -m "72: a change"', repository({ preCommit: 'missing', tasks: false })), false);
  });

  it('refuses a commit in a worktree of a repository that has hooks but where this worktree has none', () => {
    const main = repository({ hooksPath: '.githooks' });
    const linked = `${main}-linked`;
    execFileSync('git', ['-C', main, 'worktree', 'add', '-q', linked, '-b', '73-a-linked-line']);
    assert.equal(refused('git commit -m "72: a change"', linked), true);
    assert.equal(refused('git commit -m "72: a change"', main), false);
  });

  it('names pnpm install where the pre-commit hook is missing', () => {
    assert.ok(
      reasonFor(
        'git commit -m "72: a change"',
        repository({ preCommit: 'missing', hooksPath: '.githooks' }),
      ).includes('pnpm install'),
    );
  });

  it('reads the hook from the worktree -C names', () => {
    const missing = repository({ preCommit: 'missing', hooksPath: '.githooks' });
    assert.equal(refused(`git -C ${missing} commit -m "72: a change"`, clean), true);
    assert.equal(refused(`git -C ${clean} commit -m "72: a change"`, missing), false);
  });

  for (const command of [
    'git commit -m "72: a change"',
    'git commit -am "72: a change"',
    'git commit -mn',
    'git commit -m "72: refuse --no-verify"',
    'git commit -uno -m "72: a change"',
    "git commit --allow-empty -m '72: a title' --trailer 'Agent-Model: x'",
    'DISABLE_MODEL_CHECK=1 git commit -m "72: a change"',
    'git commit --no-verbose -m "72: a change"',
    'VP_GIT_HOOKS=1 git commit -m "72: a change"',
  ]) {
    it(`passes ${command}`, () => {
      assert.equal(refused(command, clean), false);
    });
  }
});

describe('the tooling gates', () => {

  it('names ./do check only where the repository has it', () => {
    assert.ok(
      reasonFor('git commit -n -m "72: a change"', repository()).includes('`./do check`'),
    );
    const without = reasonFor(
      'git commit -n -m "72: a change"',
      repository({ tasks: ['ready'] }),
    );
    assert.ok(!without.includes('./do check'));
    assert.ok(without.includes('the pre-commit hook'));
  });

  it('names pnpm install only where pnpm-lock.yaml is at the root', () => {
    assert.ok(
      reasonFor(
        'git commit -m "72: a change"',
        repository({ preCommit: 'missing', hooksPath: '.githooks', pnpm: true }),
      ).includes('pnpm install'),
    );
    const without = reasonFor(
      'git commit -m "72: a change"',
      repository({ preCommit: 'missing', hooksPath: '.githooks', pnpm: false }),
    );
    assert.ok(!without.includes('pnpm'));
    assert.ok(without.includes("Install the repository's git hooks"));
  });
});

describe('a push, a commit or a check piped into another command', () => {
  for (const command of [
    'git push origin HEAD:main 2>&1 | tail -2',
    'git -C . commit -m "72: a change" | cat',
    './do check | tail -20',
    'tsc --noEmit | grep error',
    'CI=1 vp lint | jq .',
    '/work/do check | tail -20',
    'for r in a b; do git push | tail -1; done',
    'for r in a b; do CI=1 ./do check | tail -3; done',
  ])
    it(`refuses ${command}`, () => {
      assert.ok(reasonFor(command, repository()).includes('exit status'));
    });

  for (const command of [
    'git push origin HEAD:main > out.log 2>&1',
    './do check > out.log 2>&1; tail -20 out.log',
    'git log --oneline | head -5',
    'git status || echo no',
    'echo done | tee out.log',
    'for n in a b; do type $n | head -1; done',
    'while read -r line; do echo "$line" | wc -c; done < notes.txt',
  ])
    it(`passes ${command}`, () => {
      assert.equal(refused(command, repository()), false);
    });
});

describe('gh pr ready', () => {
  const clean = repository();

  for (const command of ['gh pr ready 77', 'gh pr ready', 'git push && gh pr ready 77']) {
    it(`refuses ${command}`, () => {
      assert.equal(refused(command, clean), true);
    });
  }

  it('names ./do ready', () => {
    assert.ok(reasonFor('gh pr ready 77', clean).includes('./do ready'));
  });

  for (const command of [
    'gh pr ready 77 --undo',
    './do ready 77',
    'gh pr view 77 --json body',
    'gh pr checks 77',
  ]) {
    it(`passes ${command}`, () => {
      assert.equal(refused(command, clean), false);
    });
  }
});

describe('gh pr ready where ./do has a ready task', () => {
  it('files a refusal only where ./do has a ready task', () => {
    assert.equal(refused('gh pr ready 77', repository()), true);
    assert.equal(refused('gh pr ready 77', repository({ tasks: ['check'] })), false);
    assert.equal(refused('gh pr ready 77', repository({ tasks: false })), false);
  });
});

describe('a tool call', () => {
  it('passes when it is not bash', () => {
    assert.equal(handler()({ toolName: 'read', input: {} }, { cwd: repository() }), undefined);
  });
});
