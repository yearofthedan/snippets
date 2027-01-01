import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentOf, wordsPerCommand } from './shell-words.ts';

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/* simplified: the Windows forms — a drive alias, a stray `:` before `\` or a drive letter,
   `\\?\` — are not read, since no session here runs on Windows; upgrade when one does. */
export const resolveCallCwd = (named: string, sessionCwd: string): string => {
  let at = /^:(?=[/~]|\.\.?[/\\])/.test(named) ? named.slice(1) : named;
  if (at.startsWith('@/') || at === '@~' || at.startsWith('@~/')) at = at.slice(1);
  at = at.replace(UNICODE_SPACES, ' ');
  if (at.toLowerCase().startsWith('file://')) {
    try {
      at = fileURLToPath(at);
    } catch {}
  }
  const home = homedir();
  const expanded =
    at === '~' || at.startsWith('~/') || at.startsWith('~\\')
      ? home + at.slice(1)
      : at.startsWith('~')
        ? join(home, at.slice(1))
        : at;
  return /^\/+$/.test(expanded) ? sessionCwd : resolve(sessionCwd, expanded);
};

export const callDirectory = (input: Record<string, unknown>, sessionCwd: string): string => {
  const named = input.cwd;
  return typeof named === 'string' && named !== '' ? resolveCallCwd(named, sessionCwd) : sessionCwd;
};

const ONLY_THE_SHELL_CAN_READ = /[`$*?[\\]|^[-~]/;

export type Directory = { dir: string; unread: string | undefined };

export const enter = ({ dir, unread }: Directory, target: string): Directory => {
  const named = target === '~' || target.startsWith('~/') ? homedir() + target.slice(1) : target;
  if (ONLY_THE_SHELL_CAN_READ.test(named)) return { dir: resolve(dir, named), unread: target };
  return { dir: resolve(dir, named), unread: isAbsolute(named) ? undefined : unread };
};

export type CommandInItsDirectory = Directory & {
  program: string;
  words: string[];
  env: Record<string, string>;
  dirIfCdFails: string;
};

export const commandsInTheirDirectory = (line: string, dir: string): CommandInItsDirectory[] => {
  const commands: CommandInItsDirectory[] = [];
  let at: Directory = { dir, unread: undefined };
  let dirIfCdFails = dir;
  for (const found of wordsPerCommand(line)) {
    const { env, rest: words } = environmentOf(found);
    const program = words[0]?.split('/').pop() ?? '';
    if (program === 'cd') {
      const target = words[1];
      if (target === undefined) continue;
      if (existsSync(at.dir)) dirIfCdFails = at.dir;
      at = enter(at, target);
      continue;
    }
    commands.push({ program, words, env, ...at, dirIfCdFails });
  }
  return commands;
};
