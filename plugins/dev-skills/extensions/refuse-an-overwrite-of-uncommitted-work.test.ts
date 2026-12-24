import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { bashCalls } from './fixtures/bash-calls.ts';
import { repository } from './fixtures/repository.ts';
import refuseAnOverwriteOfUncommittedWork from './refuse-an-overwrite-of-uncommitted-work.ts';

const { handler, refused, reasonFor } = bashCalls(refuseAnOverwriteOfUncommittedWork);

describe('a git restore or checkout', () => {
  const dirty = repository({ dirty: ['notes.txt', 'plan/beats.md'] });
  const clean = repository();
  const untracked = repository({ untracked: ['fresh.txt'] });
  const twoC = repository();
  const throughTwoC = `git -C ${dirname(twoC)} -C ${basename(twoC)} restore notes.txt`;

  for (const command of [
    'git restore notes.txt',
    'git checkout notes.txt',
    'git restore plan',
    'git restore .',
    'git restore --worktree notes.txt',
    'git restore --staged --worktree notes.txt',
    'git restore -SW notes.txt',
    'git restore -- notes.txt',
    "git restore '*.txt'",
    'git restore :/',
  ]) {
    it(`refuses ${command}, which would overwrite a change`, () => {
      assert.equal(refused(command, dirty), true);
    });
  }

  it('refuses git restore behind -C into the repository holding the change', () => {
    assert.equal(refused(`git -C ${dirty} restore notes.txt`, clean), true);
  });

  for (const [command, path] of [
    ['git restore notes.txt', 'notes.txt'],
    ['git restore notes.txt plan/beats.md', 'plan/beats.md'],
  ] as const) {
    it(`names ${command} in the reason it gives`, () => {
      assert.ok(reasonFor(command, dirty).includes(path));
    });
  }

  it('names a stash that undoes the refused paths alone, in their own checkout, and keeps a copy', () => {
    const cwd = repository();
    const git = (...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    const spaced = "plan/the writer's beats.md";
    writeFileSync(join(cwd, spaced), 'as committed\n');
    git('add', spaced);
    git('commit', '-qm', 'a path with a space and a quote');
    for (const path of ['notes.txt', spaced, 'plan/beats.md']) writeFileSync(join(cwd, path), 'a change\n');

    const command = `cd ${cwd} && git checkout -- notes.txt "${spaced}"`;
    const stash = /`(git [^`]*stash push [^`]*)`/.exec(reasonFor(command, clean))?.[1] ?? '';
    execFileSync('sh', ['-c', stash], { cwd: clean });

    assert.equal(git('diff', '--name-only').trim(), 'plan/beats.md');
    assert.deepEqual(git('stash', 'show', '--name-only', '-z').split('\0').filter(Boolean), ['notes.txt', spaced]);
  });

  it('says to leave the stash in the list every worktree shares, and to ask about changes that are not its own', () => {
    const reason = reasonFor('git checkout notes.txt', dirty);
    assert.ok(reason.includes('git stash pop'));
    assert.ok(reason.includes('ask the builder'));
  });

  for (const [command, cwd] of [
    ['git restore --staged notes.txt', dirty],
    ['git status', dirty],
    ['git restore notes.txt', clean],
    ['git restore fresh.txt', untracked],
  ] as [string, string][]) {
    it(`passes ${command} where the tree holds nothing for it`, () => {
      assert.equal(refused(command, cwd), false);
    });
  }

  it('passes git restore where two -C options lead to the repository', () => {
    assert.equal(refused(throughTwoC, clean), false);
  });

  it('refuses git restore in a directory git cannot be asked about', () => {
    assert.equal(refused('git restore notes.txt', mkdtempSync(join(tmpdir(), 'not-a-repository-'))), true);
  });
});

describe('a tool call', () => {
  it('passes when it is not bash', () => {
    assert.equal(handler()({ toolName: 'read', input: {} }, { cwd: repository() }), undefined);
  });
});
