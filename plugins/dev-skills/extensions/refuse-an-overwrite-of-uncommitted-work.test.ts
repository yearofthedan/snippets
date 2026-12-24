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

  describe('in a folder the command names', () => {
    const missing = join(clean, 'made-by-the-command');

    for (const command of [
      `git clone -q . ${missing} && cd ${missing} && git checkout -q origin/main`,
      `git clone -q . ${missing} && git -C ${missing} checkout -- notes.txt`,
      `cd "$T" && cd ${clean} && git checkout -b fresh`,
      `git -C "$T" -C ${clean} checkout -b fresh`,
      'git -C "$T" restore --staged notes.txt',
    ]) {
      it(`passes ${command}`, () => {
        assert.equal(refused(command, dirty), false);
      });
    }

    it('refuses a path that reaches out of a folder the command makes', () => {
      assert.equal(refused('mkdir made && cd made && git checkout -- ../notes.txt', dirty), true);
    });

    it('refuses a checkout that a failed cd would leave in the folder before it', () => {
      const reason = reasonFor(`cd ${dirty}; cd ${missing}; git checkout -- notes.txt`, clean);
      assert.ok(reason.includes(`git -C '${dirty}' stash push`));
    });

    it('passes a checkout in a folder the command makes outside any repository', () => {
      const outside = mkdtempSync(join(tmpdir(), 'outside-'));
      assert.equal(refused(`git clone -q ${clean} made && cd made && git checkout -q origin/main`, outside), false);
    });

    for (const [command, folder] of [
      ['T=/tmp/a; git -C $T checkout -q --detach HEAD', '$T'],
      ['cd "$T" && git checkout -- notes.txt', '$T'],
      ['cd "$T" && cd plan && git checkout -- beats.md', '$T'],
      ['git -C $T/../other checkout -- notes.txt', '$T/../other'],
      ['cd - && git checkout -- notes.txt', '-'],
      ['cd /tmp/x* && git checkout -- notes.txt', '/tmp/x*'],
      ['cd my\\ notes && git checkout -- notes.txt', 'my\\'],
    ] as const) {
      it(`asks for the full path in ${command}, and claims no changes`, () => {
        const reason = reasonFor(command, clean);
        assert.ok(reason.includes(`\`${folder}\``));
        assert.ok(reason.includes('full path'));
        assert.ok(!reason.includes('stash'));
      });
    }

    for (const [state, tree, wanted] of [
      ['refuses', dirty, true],
      ['passes', clean, false],
    ] as const) {
      it(`${state} a checkout under ~ by what the home folder holds`, (test) => {
        const home = process.env.HOME;
        test.after(() => {
          process.env.HOME = home;
        });
        process.env.HOME = dirname(tree);
        const elsewhere = mkdtempSync(join(tmpdir(), 'elsewhere-'));
        assert.equal(refused(`cd ~/${basename(tree)} && git checkout -- notes.txt`, elsewhere), wanted);
        assert.equal(refused(`git -C ~/${basename(tree)} checkout -- notes.txt`, elsewhere), wanted);
      });
    }
  });
});

describe('a tool call', () => {
  it('passes when it is not bash', () => {
    assert.equal(handler()({ toolName: 'read', input: {} }, { cwd: repository() }), undefined);
  });
});
