import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import refuseASharedWorktreeStep, { type Extension } from './refuse-a-shared-worktree-step.ts';


type Handler = (
  event: { toolName: string; input: Record<string, unknown> },
  context: { cwd: string },
) => unknown;

const handler = (): Handler => {
  let registered: Handler | undefined;
  const pi: Extension = {
    on: (_event, next) => {
      registered = next as Handler;
    },
  };
  refuseASharedWorktreeStep(pi);
  if (registered === undefined) throw new Error('the extension registered no handler');
  return registered;
};

type Tree = {
  branch?: string;
  dirty?: string[];
  untracked?: string[];
  preCommit?: 'installed' | 'missing' | 'not executable';
  hooksPath?: string;
  tasks?: string[] | false;
  pnpm?: boolean;
};

const executable = (path: string): void => {
  writeFileSync(path, '#!/bin/sh\nexit 0\n');
  chmodSync(path, 0o755);
};

const repository = ({
  branch = '73-fix-a-dodgy-restore',
  dirty = [],
  untracked = [],
  preCommit = 'installed',
  hooksPath,
  tasks = ['ready', 'check'],
  pnpm = true,
}: Tree = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), 'refuse-a-shared-worktree-step-'));
  execFileSync('git', ['init', '-q', '-b', branch, dir]);
  writeFileSync(join(dir, 'notes.txt'), 'as committed\n');
  mkdirSync(join(dir, 'plan'), { recursive: true });
  writeFileSync(join(dir, 'plan/beats.md'), 'as committed\n');
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', [
    '-C',
    dir,
    '-c',
    'user.email=t@example.com',
    '-c',
    'user.name=t',
    'commit',
    '-qm',
    'base',
  ]);
  if (tasks !== false) {
    executable(join(dir, 'do'));
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    for (const task of tasks) executable(join(dir, 'scripts', task));
  }
  if (pnpm) writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
  const hooks = join(dir, hooksPath ?? '.git/hooks');
  if (hooksPath !== undefined)
    execFileSync('git', ['-C', dir, 'config', 'core.hooksPath', hooksPath]);
  if (preCommit !== 'missing') {
    mkdirSync(hooks, { recursive: true });
    const hook = join(hooks, 'pre-commit');
    writeFileSync(hook, '#!/bin/sh\nexit 0\n');
    chmodSync(hook, preCommit === 'installed' ? 0o755 : 0o644);
  }
  for (const path of dirty) writeFileSync(join(dir, path), 'a change not committed\n');
  for (const path of untracked) writeFileSync(join(dir, path), 'new\n');
  return dir;
};

const repositoryToSwitchIn = (): { main: string; linked: string } => {
  const main = repository();
  execFileSync('git', ['-C', main, 'branch', '73-another-line']);
  execFileSync('git', ['-C', main, 'update-ref', 'refs/remotes/origin/73-a-remote-line', 'HEAD']);
  const linked = `${main}-linked`;
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', linked, '-b', '73-a-linked-line']);
  writeFileSync(join(linked, 'notes.txt'), 'a change not committed\n');
  return { main, linked };
};

const refused = (command: string, sessionCwd: string, namedCwd?: string): boolean =>
  handler()(
    { toolName: 'bash', input: namedCwd === undefined ? { command } : { command, cwd: namedCwd } },
    { cwd: sessionCwd },
  ) !== undefined;

const reasonFor = (command: string, cwd: string): string =>
  (handler()({ toolName: 'bash', input: { command } }, { cwd }) as { reason?: string } | undefined)
    ?.reason ?? '';
describe('the directory the call runs in', () => {
  const main = repository({ branch: 'main' });
  const linked = `${main}-linked`;
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', linked, '-b', '73-a-linked-line']);

  it('passes a branch switch in the worktree the call names, not the session', () => {
    assert.equal(refused('git switch -c 74-a-new-line', main, linked), false);
  });

  it('refuses a branch switch in the main worktree the call names', () => {
    assert.equal(refused('git switch -c 74-a-new-line', linked, main), true);
  });

  it('reads a switch after cd against the worktree the cd names', () => {
    assert.equal(refused(`cd ${linked} && git switch -c 74-a-new-line`, main), false);
    assert.equal(refused(`cd ${main} && git switch -c 74-a-new-line`, linked), true);
  });

  it('resolves a relative cd against the directory the call runs in', () => {
    assert.equal(refused(`cd ${basename(linked)} && git switch -c 74-a-new-line`, dirname(linked)), false);
    assert.equal(refused(`cd ${basename(main)} && git switch -c 74-a-new-line`, dirname(main)), true);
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

describe('a branch switch', () => {
  const { main, linked } = repositoryToSwitchIn();

  for (const command of [
    'git switch 73-another-line',
    'git switch -c 73-new',
    'git switch -',
    'git checkout 73-another-line',
    'git checkout -',
    'git checkout 73-a-remote-line',
    'git checkout -b 73-new',
    'git checkout --detach 73-another-line',
  ]) {
    it(`refuses ${command} in the main worktree`, () => {
      assert.equal(refused(command, main), true);
    });
  }

  it('names the worktree the planned pull request starts in', () => {
    assert.ok(reasonFor('git switch 73-another-line', main).includes('git worktree add'));
  });

  for (const command of [
    'git switch 73-another-line',
    'git checkout 73-another-line',
    'git checkout -b 73-new',
    'git checkout 73-a-remote-line',
  ]) {
    it(`passes ${command} in a linked worktree`, () => {
      assert.equal(refused(command, linked), false);
    });
  }

  for (const command of [
    'git worktree add ../73-new -b 73-new origin/main',
    'git checkout notes.txt',
    'git checkout -- notes.txt',
    'git checkout HEAD -- notes.txt',
    'git switch --help',
  ]) {
    it(`passes ${command} in the main worktree`, () => {
      assert.equal(refused(command, main), false);
    });
  }

  it('passes behind -C, read against the worktree it names', () => {
    assert.equal(refused(`git -C ${linked} switch 73-another-line`, main), false);
  });
});

describe('a worktree add', () => {
  const { main } = repositoryToSwitchIn();

  for (const command of ['git worktree add ../73-new -b 73-new main', 'git worktree add -B 73-new ../73-new main']) {
    it(`refuses ${command}, which starts from local main`, () => {
      assert.equal(refused(command, main), true);
    });
  }

  it('names origin/main in the reason it gives', () => {
    assert.ok(reasonFor('git worktree add ../73-new -b 73-new main', main).includes('origin/main'));
  });

  for (const command of [
    'git worktree add ../73-new -b 73-new origin/main',
    'git worktree add ../73-new -b 73-new 73-another-line',
    'git worktree add ../73-another-line 73-another-line',
    'git worktree add -b main ../main-copy origin/main',
    'git worktree list',
  ]) {
    it(`passes ${command}`, () => {
      assert.equal(refused(command, main), false);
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
