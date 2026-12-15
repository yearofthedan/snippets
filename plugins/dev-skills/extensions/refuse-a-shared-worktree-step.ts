import { resolve } from 'node:path';
import { callDirectory } from './lib/call-cwd.ts';
import { environmentOf, git, gitInvocation, hasDoTask, repositoryRoot } from './lib/git-call.ts';
import { wordsPerCommand } from './lib/shell-words.ts';

type ToolCall = { toolName: string; input: Record<string, unknown> };
type Context = { cwd: string };
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(
    event: 'tool_call',
    handler: (event: ToolCall, context: Context) => ToolCallResult | Promise<ToolCallResult>,
  ): void;
};

const SWITCH_FLAGS: Record<string, true> = {
  '-b': true,
  '-B': true,
  '-c': true,
  '-C': true,
  '--orphan': true,
  '--detach': true,
};

const isMainWorktree = (cwd: string): boolean => {
  const paths = git(cwd, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  const [directory, common] = paths.out.trim().split('\n');
  return !paths.failed && directory !== undefined && directory === common;
};

const namesABranch = (cwd: string, word: string): boolean =>
  !git(cwd, ['rev-parse', '--verify', '-q', `${word}^{commit}`]).failed ||
  git(cwd, ['for-each-ref', '--count=1', `refs/remotes/*/${word}`]).out.trim() !== '';

const switchRefusal = (subcommand: string, args: string[], cwd: string): string | undefined => {
  if (args.includes('--help') || args.includes('-h')) return undefined;
  const words = args.includes('--') ? [] : args;
  const switches =
    subcommand === 'switch' ||
    words.some((word) => word === '-' || Object.hasOwn(SWITCH_FLAGS, word)) ||
    words.some((word) => !word.startsWith('-') && namesABranch(cwd, word));
  if (!switches) return undefined;
  if (!isMainWorktree(cwd)) return undefined;
  return 'This is the main worktree, which the builder and other sessions share: a branch switch here moves their work. Do the work in a worktree of its own: `git worktree add ../<branch> -b <branch> origin/main`.';
};

const WORKTREE_ADD_OPTIONS_THAT_TAKE_A_VALUE: Record<string, true> = { '-b': true, '-B': true, '--reason': true };

const staleStartRefusal = (args: string[]): string | undefined => {
  if (args[0] !== 'add') return undefined;
  const positionals: string[] = [];
  for (let index = 1; index < args.length; index += 1) {
    const word = args[index] ?? '';
    if (Object.hasOwn(WORKTREE_ADD_OPTIONS_THAT_TAKE_A_VALUE, word)) index += 1;
    else if (!word.startsWith('-')) positionals.push(word);
  }
  if (positionals[1] !== 'main') return undefined;
  return 'Local `main` can be behind the remote, so a branch cut from it is checked against a stale tree. Fetch, then start from `origin/main`: `git fetch origin && git worktree add ../<branch> -b <branch> origin/main`.';
};


const notReadyYet =
  'A pull request is marked ready with `./do ready <pr>`, which checks the tree, CI on the head commit and the body first.';

const gitReason = (subcommand: string, args: string[], cwd: string): string | undefined => {
  if (subcommand === 'switch' || subcommand === 'checkout') return switchRefusal(subcommand, args, cwd);
  if (subcommand === 'worktree') return staleStartRefusal(args);
  return undefined;
};

export default function refuseASharedWorktreeStep(pi: Extension): void {
  pi.on('tool_call', (event, context) => {
    if (event.toolName !== 'bash') return undefined;
    const command = event.input.command;
    if (typeof command !== 'string') return undefined;
    let dir = callDirectory(event.input, context.cwd);
    for (const found of wordsPerCommand(command)) {
      const { rest: words } = environmentOf(found);
      const program = words[0]?.split('/').pop() ?? '';
      if (program === 'cd') {
        const target = words[1];
        if (target !== undefined) dir = resolve(dir, target);
        continue;
      }
      if (program === 'gh') {
        const ready = words.indexOf('pr') >= 0 && words[words.indexOf('pr') + 1] === 'ready';
        const root = repositoryRoot(dir);
        if (ready && !words.includes('--undo') && root !== undefined && hasDoTask(root, 'ready'))
          return { block: true, reason: notReadyYet };
        continue;
      }
      if (program !== 'git') continue;
      const invocation = gitInvocation(words, dir);
      if (invocation === undefined) continue;
      const reason = gitReason(invocation.subcommand, invocation.args, invocation.cwd);
      if (reason !== undefined) return { block: true, reason };
    }
    return undefined;
  });
}
