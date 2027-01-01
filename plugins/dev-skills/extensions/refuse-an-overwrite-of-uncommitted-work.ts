import { existsSync } from 'node:fs';
import { callDirectory, commandsInTheirDirectory } from './lib/call-cwd.ts';
import { gitInvocation } from './lib/git-command.ts';
import { git, repositoryRoot } from './lib/repository.ts';

type ToolCall = { toolName: string; input: Record<string, unknown> };
type Context = { cwd: string };
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(
    event: 'tool_call',
    handler: (event: ToolCall, context: Context) => ToolCallResult | Promise<ToolCallResult>,
  ): void;
};

const holdsUncommittedWork = (cwd: string, path: string): boolean => {
  const status = git(cwd, ['status', '--porcelain', '--', path]);
  if (status.failed) return true;
  return status.out
    .split('\n')
    .some((line) => line.trim() !== '' && !line.startsWith('??') && !line.startsWith('!!'));
};

const quoted = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

const overwriteRefusal = (
  subcommand: string,
  args: string[],
  cwd: string | undefined,
  unread: string | undefined,
): string | undefined => {
  const named: string[] = [];
  let worktree = subcommand === 'checkout';
  let staged = false;
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? '';
    if (word === '--') {
      named.push(...args.slice(index + 1));
      break;
    }
    if (word.startsWith('-')) {
      const bundle = word.startsWith('--') ? '' : word.slice(1);
      staged = staged || word === '--staged' || bundle.includes('S');
      worktree = worktree || word === '--worktree' || bundle.includes('W');
      continue;
    }
    named.push(word);
  }
  if (named.length === 0 || (!worktree && staged)) return undefined;
  if (unread !== undefined)
    return `This check can't tell which folder \`${unread}\` is, so it can't see whether \`git ${subcommand}\` would overwrite uncommitted changes there. Run it again with the folder's full path written out.`;
  if (cwd === undefined) return undefined;
  const dirty = named.filter((path) => holdsUncommittedWork(cwd, path));
  if (dirty.length === 0) return undefined;
  const names = dirty.map((path) => `\`${path}\``).join(', ');
  const stash = `git -C ${quoted(cwd)} stash push -m "<what they were>" -- ${dirty.map(quoted).join(' ')}`;
  return `${names} ${dirty.length === 1 ? 'has' : 'have'} uncommitted changes that \`git ${subcommand}\` would overwrite. If they are yours to undo, run \`${stash}\`, which undoes them and keeps a copy. Leave the stash in place: every worktree shares the list, so \`git stash pop\` can take someone else's. If any of the changes aren't yours, ask the builder.`;
};

/* simplified: a folder missing when the command is read is taken as new, so uncommitted work the command moves
   there passes; upgrade when a session is seen to move work into a new folder. */
const folderAtRisk = (cwd: string, dirIfCdFails: string | undefined): string | undefined => {
  if (existsSync(cwd)) return cwd;
  return dirIfCdFails !== undefined && repositoryRoot(dirIfCdFails) !== undefined ? dirIfCdFails : undefined;
};

export default function refuseAnOverwriteOfUncommittedWork(pi: Extension): void {
  pi.on('tool_call', (event, context) => {
    if (event.toolName !== 'bash') return undefined;
    const command = event.input.command;
    if (typeof command !== 'string') return undefined;
    const commands = commandsInTheirDirectory(command, callDirectory(event.input, context.cwd));
    for (const { program, words, dir, unread, dirIfCdFails } of commands) {
      if (program !== 'git') continue;
      const invocation = gitInvocation(words, dir, unread);
      if (invocation?.subcommand !== 'checkout' && invocation?.subcommand !== 'restore') continue;
      const cwd = folderAtRisk(invocation.cwd, invocation.cwd === dir ? dirIfCdFails : undefined);
      const reason = overwriteRefusal(invocation.subcommand, invocation.args, cwd, invocation.unread);
      if (reason !== undefined) return { block: true, reason };
    }
    return undefined;
  });
}
