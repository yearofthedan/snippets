import { spawnSync } from 'node:child_process';

export const git = (cwd: string, args: string[]): { failed: boolean; out: string } => {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return { failed: result.status !== 0, out: result.stdout ?? '' };
};

export const repositoryRoot = (cwd: string): string | undefined => {
  const root = git(cwd, ['rev-parse', '--show-toplevel']);
  const at = root.out.trim();
  return root.failed || at === '' ? undefined : at;
};

export const isMainWorktree = (cwd: string): boolean => {
  const paths = git(cwd, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  const [directory, common] = paths.out.trim().split('\n');
  return !paths.failed && directory !== undefined && directory === common;
};
