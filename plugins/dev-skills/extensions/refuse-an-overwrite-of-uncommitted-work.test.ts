import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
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
