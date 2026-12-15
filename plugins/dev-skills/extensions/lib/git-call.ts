import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { join, resolve } from 'node:path';

const GIT_OPTIONS_THAT_TAKE_A_VALUE: Record<string, true> = {
  '-c': true,
  '--config-env': true,
  '--git-dir': true,
  '--work-tree': true,
  '--namespace': true,
  '--exec-path': true,
};


export const git = (cwd: string, args: string[]): { failed: boolean; out: string } => {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return { failed: result.status !== 0, out: result.stdout ?? '' };
};

export const executable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

export const repositoryRoot = (cwd: string): string | undefined => {
  const root = git(cwd, ['rev-parse', '--show-toplevel']);
  const at = root.out.trim();
  return root.failed || at === '' ? undefined : at;
};

/* shortcut: the gate reads working-title's `./do` wrapper and `scripts/` task layout; read another layout if a repo with a different task runner adopts this extension. */
export const hasDoTask = (root: string, task: string): boolean =>
  executable(join(root, 'do')) && executable(join(root, 'scripts', task));

export const gitInvocation = (
  words: string[],
  cwd: string,
): { subcommand: string; args: string[]; cwd: string } | undefined => {
  let dir = cwd;
  let index = 1;
  while (index < words.length) {
    const word = words[index] ?? '';
    if (word === '-C') {
      const next = words[index + 1];
      if (next === undefined) return undefined;
      dir = resolve(dir, next);
      index += 2;
      continue;
    }
    if (Object.hasOwn(GIT_OPTIONS_THAT_TAKE_A_VALUE, word)) {
      index += 2;
      continue;
    }
    if (word.startsWith('-')) {
      index += 1;
      continue;
    }
    return { subcommand: word, args: words.slice(index + 1), cwd: dir };
  }
  return undefined;
};


const RUNS_ANOTHER_COMMAND: Record<string, true> = {
  env: true,
  command: true,
  builtin: true,
  exec: true,
};


export const environmentOf = (words: string[]): { env: Record<string, string>; rest: string[] } => {
  const env: Record<string, string> = {};
  let start = 0;
  while (start < words.length) {
    const program = words[start]?.split('/').pop() ?? '';
    if (Object.hasOwn(RUNS_ANOTHER_COMMAND, program)) {
      start += 1;
      continue;
    }
    const assignment = /^([A-Za-z_]\w*)=(.*)$/s.exec(words[start] ?? '');
    if (assignment === null) break;
    env[assignment[1] ?? ''] = assignment[2] ?? '';
    start += 1;
  }
  return { env, rest: words.slice(start) };
};

