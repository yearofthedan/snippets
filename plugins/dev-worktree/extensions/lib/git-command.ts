import { type Directory, enter } from './call-cwd.ts';

const GIT_OPTIONS_THAT_TAKE_A_VALUE: Record<string, true> = {
  '-c': true,
  '--config-env': true,
  '--git-dir': true,
  '--work-tree': true,
  '--namespace': true,
  '--exec-path': true,
};

export const gitInvocation = (
  words: string[],
  cwd: string,
  unread?: string,
): { subcommand: string; args: string[]; cwd: string; unread: string | undefined } | undefined => {
  let at: Directory = { dir: cwd, unread };
  let index = 1;
  while (index < words.length) {
    const word = words[index] ?? '';
    if (word === '-C') {
      const next = words[index + 1];
      if (next === undefined) return undefined;
      at = enter(at, next);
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
    return { subcommand: word, args: words.slice(index + 1), cwd: at.dir, unread: at.unread };
  }
  return undefined;
};
