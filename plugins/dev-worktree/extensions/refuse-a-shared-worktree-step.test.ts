import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { basename, dirname } from 'node:path';
import { describe, it } from 'node:test';
import { bashCalls } from '../../dev-skills/extensions/fixtures/bash-calls.ts';
import { repository, repositoryToSwitchIn } from '../../dev-skills/extensions/fixtures/repository.ts';
import refuseASharedWorktreeStep from './refuse-a-shared-worktree-step.ts';

const { handler, refused, reasonFor } = bashCalls(refuseASharedWorktreeStep);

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

  it('refuses a branch switch in a main worktree named under ~', (test) => {
    const home = process.env.HOME;
    test.after(() => {
      process.env.HOME = home;
    });
    process.env.HOME = dirname(main);
    assert.equal(refused(`cd ~/${basename(main)} && git switch -c 74-a-new-line`, linked), true);
    assert.equal(refused(`git -C ~/${basename(main)} switch -c 74-a-new-line`, linked), true);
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

describe('a tool call', () => {
  it('passes when it is not bash', () => {
    assert.equal(handler()({ toolName: 'read', input: {} }, { cwd: repository() }), undefined);
  });
});
