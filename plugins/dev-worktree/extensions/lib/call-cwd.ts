import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { environmentOf, wordsPerCommand } from './shell-words.ts';

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/* shortcut: the Windows forms — a drive alias, a stray `:` before `\` or a drive letter,
   `\\?\` — are not read, since no session here runs on Windows; read them if one does. */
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

export type CommandInItsDirectory = { program: string; words: string[]; env: Record<string, string>; dir: string };

export const commandsInTheirDirectory = (line: string, dir: string): CommandInItsDirectory[] => {
  const commands: CommandInItsDirectory[] = [];
  let at = dir;
  for (const found of wordsPerCommand(line)) {
    const { env, rest: words } = environmentOf(found);
    const program = words[0]?.split('/').pop() ?? '';
    if (program === 'cd') {
      const target = words[1];
      if (target !== undefined) at = resolve(at, target);
      continue;
    }
    commands.push({ program, words, env, dir: at });
  }
  return commands;
};
