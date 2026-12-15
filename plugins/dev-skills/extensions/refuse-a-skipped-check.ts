import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callDirectory } from './lib/call-cwd.ts';
import { environmentOf, executable, git, gitInvocation, hasDoTask, repositoryRoot } from './lib/git-call.ts';
import { pipedCommands, wordsPerCommand } from './lib/shell-words.ts';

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

const overwriteRefusal = (subcommand: string, args: string[], cwd: string): string | undefined => {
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
  if (!worktree && staged) return undefined;
  const dirty = named.filter((path) => holdsUncommittedWork(cwd, path));
  if (dirty.length === 0) return undefined;
  const names = dirty.map((path) => `\`${path}\``).join(', ');
  return `${names} ${dirty.length === 1 ? 'has' : 'have'} uncommitted changes that \`git ${subcommand}\` would overwrite. Commit them first, or ask the builder.`;
};


const pushRefusal = (args: string[]): string | undefined => {
  for (const word of args) {
    if (word === '--') return undefined;
    if (word.length >= '--no-veri'.length && '--no-verify'.startsWith(word))
      return "A push runs the repository's pre-push hook: skipping it with `--no-verify` pushes what its rules would refuse. Do what the refusal names, or stop and ask the builder.";
  }
  return undefined;
};

const COMMIT_OPTIONS_THAT_TAKE_A_VALUE: Record<string, true> = {
  '--message': true,
  '--file': true,
  '--reuse-message': true,
  '--reedit-message': true,
  '--template': true,
  '--author': true,
  '--date': true,
  '--cleanup': true,
  '--trailer': true,
  '--fixup': true,
  '--squash': true,
};
const COMMIT_SHORT_OPTIONS_THAT_TAKE_A_VALUE = 'mFCct';
const COMMIT_SHORT_OPTIONS_WITH_AN_ATTACHED_VALUE = 'uS';

/* shortcut: reads the flag alone; a hook path changed by `-c core.hooksPath` or `git config`
   passes, until an agent is seen to reach for one. */
const commitRefusal = (args: string[], skip: string): string | undefined => {
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? '';
    if (word === '--') return undefined;
    if (word.length >= '--no-veri'.length && '--no-verify'.startsWith(word)) return skip;
    if (Object.hasOwn(COMMIT_OPTIONS_THAT_TAKE_A_VALUE, word)) {
      index += 1;
      continue;
    }
    if (!word.startsWith('-') || word.startsWith('--')) continue;
    for (let at = 1; at < word.length; at += 1) {
      const flag = word[at] ?? '';
      if (flag === 'n') return skip;
      if (COMMIT_SHORT_OPTIONS_THAT_TAKE_A_VALUE.includes(flag)) {
        if (at === word.length - 1) index += 1;
        break;
      }
      if (COMMIT_SHORT_OPTIONS_WITH_AN_ATTACHED_VALUE.includes(flag)) break;
    }
  }
  return undefined;
};

const HOOKS_OFF = ['HUSKY', 'VP_GIT_HOOKS', 'VITE_GIT_HOOKS'];

const hooksOffRefusal = (env: Record<string, string>, check: string): string | undefined => {
  const off = HOOKS_OFF.find((name) => env[name] === '0');
  return off === undefined
    ? undefined
    : `\`${off}=0\` turns the pre-commit hook off, so the commit would land without ${check}. Commit without it.`;
};


const hookPath = (cwd: string): string | undefined => {
  const hooks = git(cwd, ['rev-parse', '--path-format=absolute', '--git-path', 'hooks']);
  const at = hooks.out.trim();
  return hooks.failed || at === '' ? undefined : join(at, 'pre-commit');
};

const mainWorktreeRoot = (cwd: string): string | undefined => {
  const list = git(cwd, ['worktree', 'list', '--porcelain']);
  if (list.failed) return undefined;
  const first = list.out.split('\n').find((line) => line.startsWith('worktree '));
  return first === undefined ? undefined : first.slice('worktree '.length);
};

const hooksAreSetUp = (cwd: string): boolean => {
  const configured = git(cwd, ['config', '--get', 'core.hooksPath']);
  if (!configured.failed && configured.out.trim() !== '') return true;
  const root = mainWorktreeRoot(cwd);
  const hook = root === undefined ? undefined : hookPath(root);
  return hook !== undefined && executable(hook);
};

const hooklessRefusal = (cwd: string, check: string): string | undefined => {
  const hook = hookPath(cwd);
  if (hook === undefined || executable(hook) || !hooksAreSetUp(cwd)) return undefined;
  const root = repositoryRoot(cwd);
  const how =
    root !== undefined && existsSync(join(root, 'pnpm-lock.yaml'))
      ? 'Run `pnpm install` in the checkout, which installs the hooks, then commit.'
      : "Install the repository's git hooks in the checkout, then commit.";
  return `This checkout has no pre-commit hook git can run (\`${hook}\`), so the commit would land without ${check}. ${how}`;
};


/* shortcut: only `git push`, `git commit`, `./do`, `tsc` and `vp` are watched when piped; a check run behind `pnpm exec` or `npx` passes; watch those once a session is seen to hide a failure that way. */
const PIPED_SUBCOMMANDS: Record<string, true> = { push: true, commit: true };
const PIPED_PROGRAMS: Record<string, true> = { do: true, tsc: true, vp: true };

const pipedRefusal = (command: string): string | undefined => {
  for (const found of pipedCommands(command)) {
    const { rest } = environmentOf(found);
    const program = rest[0]?.split('/').pop() ?? '';
    const subcommand = program === 'git' ? gitInvocation(rest, '.')?.subcommand : undefined;
    if (
      Object.hasOwn(PIPED_PROGRAMS, program) ||
      (subcommand !== undefined && Object.hasOwn(PIPED_SUBCOMMANDS, subcommand))
    )
      return `\`${rest.slice(0, 2).join(' ')}\` is piped into another command, which hides its exit status: a failed push, commit or check reads as success. Send its output to a file with \`> out.log 2>&1\`, then read its exit status and the file.`;
  }
  return undefined;
};


const gitReason = (
  subcommand: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
): string | undefined => {
  if (subcommand === 'checkout' || subcommand === 'restore') return overwriteRefusal(subcommand, args, cwd);
  if (subcommand === 'push') return pushRefusal(args);
  if (subcommand !== 'commit') return undefined;
  const root = repositoryRoot(cwd);
  const hasCheck = root !== undefined && hasDoTask(root, 'check');
  const check = hasCheck ? '`./do check`' : 'the pre-commit hook';
  const skip = `A commit runs the pre-commit hook${hasCheck ? ', which runs `./do check`' : ''}: skipping it with \`--no-verify\` or \`-n\` commits what the checks have not passed. Fix what fails, or stop and ask the builder.`;
  return commitRefusal(args, skip) ?? hooksOffRefusal(env, check) ?? hooklessRefusal(cwd, check);
};

export default function refuseASkippedCheck(pi: Extension): void {
  pi.on('tool_call', (event, context) => {
    if (event.toolName !== 'bash') return undefined;
    const command = event.input.command;
    if (typeof command !== 'string') return undefined;
    const piped = pipedRefusal(command);
    if (piped !== undefined) return { block: true, reason: piped };
    let dir = callDirectory(event.input, context.cwd);
    for (const found of wordsPerCommand(command)) {
      const { env, rest: words } = environmentOf(found);
      const program = words[0]?.split('/').pop() ?? '';
      if (program === 'cd') {
        const target = words[1];
        if (target !== undefined) dir = resolve(dir, target);
        continue;
      }
      if (program !== 'git') continue;
      const invocation = gitInvocation(words, dir);
      if (invocation === undefined) continue;
      const reason = gitReason(invocation.subcommand, invocation.args, invocation.cwd, env);
      if (reason !== undefined) return { block: true, reason };
    }
    return undefined;
  });
}
