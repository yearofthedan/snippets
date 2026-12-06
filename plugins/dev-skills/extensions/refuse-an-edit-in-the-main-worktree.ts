import { spawnSync } from 'node:child_process';
import { resolveCallCwd, callDirectory } from './lib/call-cwd.ts';
import { nearestDirectory, pathsOf, unwrapped } from './lib/edited-paths.ts';
import { UNRESOLVED, commandsOf } from './lib/shell-words.ts';

type ToolCall = { toolName: string; input: Record<string, unknown> };
type Context = { cwd: string };
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(
    event: 'tool_call',
    handler: (event: ToolCall, context: Context) => ToolCallResult | Promise<ToolCallResult>,
  ): void;
};

const URL_SCHEME = /^(?!file:\/\/)[a-z][a-z0-9+.-]*:\/\//i;

const git = (cwd: string, args: string[]): { failed: boolean; out: string } => {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return { failed: result.status !== 0, out: result.stdout ?? '' };
};

const isMainWorktree = (cwd: string): boolean => {
  const paths = git(cwd, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  const [directory, common] = paths.out.trim().split('\n');
  return !paths.failed && directory !== undefined && directory === common;
};

const ignoredByGit = (cwd: string, path: string): boolean =>
  !git(cwd, ['check-ignore', '-q', '--', path]).failed;

const landsInTheMainWorktree = (path: string): boolean => {
  const directory = nearestDirectory(path);
  return isMainWorktree(directory) && !ignoredByGit(directory, path);
};

const moveDestinations = (input: Record<string, unknown>): string[] =>
  typeof input.input === 'string'
    ? [...input.input.matchAll(/^[ \t]*MV(?:[ \t]*:[ \t]*|[ \t]+)(\S.*?)[ \t]*$/gm)].map(
        ([, destination]) => destination.replace(/^(["'])(.*)\1$/, '$2'),
      )
    : [];

const positionals = (words: string[]): string[] =>
  words.filter((word) => !word.startsWith('-') && !UNRESOLVED.test(word));

const editedInPlace = (
  words: string[],
  inPlace: RegExp,
  scriptFlag: RegExp,
): string[] => {
  if (!words.slice(1).some((word) => inPlace.test(word))) return [];
  const rest: string[] = [];
  let scripted = false;
  for (let at = 1; at < words.length; at += 1) {
    const word = words[at] as string;
    if (scriptFlag.test(word)) {
      scripted = true;
      at += 1;
    } else rest.push(word);
  }
  const files = positionals(rest);
  return scripted ? files : files.slice(1);
};

/* shortcut: `sd`, `sed -i` and `perl -i` are the in-place editors read; `sd` flags that take a value (`-f`), `awk -i inplace`, `cp`, `mv` and `rm` are not. */
const filesWritten = (words: string[]): string[] => {
  switch (words[0]?.split('/').pop()) {
    case 'tee':
      return positionals(words.slice(1));
    case 'sd':
      return positionals(words.slice(1)).slice(2);
    case 'sed':
      return editedInPlace(words, /^(-[a-zA-Z]*i\S*|--in-place(=.*)?)$/, /^-[a-zA-Z]*[ef]$/);
    case 'perl':
      return editedInPlace(words, /^-[pnla0-9]*i(\.\S*)?$/, /^-[a-zA-Z]*[eE]$/);
    default:
      return [];
  }
};

const shellWriteTargets = (input: Record<string, unknown>, cwd: string): string[] => {
  const command = input.command;
  if (typeof command !== 'string') return [];
  let dir = cwd;
  const named: string[] = [];
  for (const { words, targets } of commandsOf(command)) {
    const [program, destination] = words;
    if (program === 'cd' && destination !== undefined && !UNRESOLVED.test(destination))
      dir = resolveCallCwd(destination, dir);
    for (const path of [...targets, ...filesWritten(words)].map(unwrapped))
      if (!URL_SCHEME.test(path)) named.push(resolveCallCwd(path, dir));
  }
  return named;
};

export default function refuseAnEditInTheMainWorktree(pi: Extension): void {
  pi.on('tool_call', (event, context) => {
    const edits = event.toolName === 'edit' || event.toolName === 'write';
    const shells = event.toolName === 'bash';
    if (!edits && !shells) return undefined;
    const cwd = callDirectory(event.input, context.cwd);
    const named = shells
      ? shellWriteTargets(event.input, cwd)
      : [...pathsOf(event.input), ...moveDestinations(event.input)];
    const refused = named
      .map(unwrapped)
      .filter((path) => !URL_SCHEME.test(path))
      .map((path) => resolveCallCwd(path, cwd))
      .filter((path) => !path.startsWith('/dev/'))
      .filter(landsInTheMainWorktree);
    if (refused.length === 0) return undefined;
    const names = refused.map((path) => `\`${path}\``).join(', ');
    return {
      block: true,
      reason: `${names} ${refused.length === 1 ? 'is' : 'are'} in the main worktree, which the builder and other sessions share. Give the path absolute, under the worktree your dispatch names.`,
    };
  });
}
