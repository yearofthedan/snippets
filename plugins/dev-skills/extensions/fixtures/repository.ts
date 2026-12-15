import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Tree = {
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

export const repository = ({
  branch = '73-fix-a-dodgy-restore',
  dirty = [],
  untracked = [],
  preCommit = 'installed',
  hooksPath,
  tasks = ['ready', 'check'],
  pnpm = true,
}: Tree = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), 'dev-skills-repository-'));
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

export const repositoryToSwitchIn = (): { main: string; linked: string } => {
  const main = repository();
  execFileSync('git', ['-C', main, 'branch', '73-another-line']);
  execFileSync('git', ['-C', main, 'update-ref', 'refs/remotes/origin/73-a-remote-line', 'HEAD']);
  const linked = `${main}-linked`;
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', linked, '-b', '73-a-linked-line']);
  writeFileSync(join(linked, 'notes.txt'), 'a change not committed\n');
  return { main, linked };
};
