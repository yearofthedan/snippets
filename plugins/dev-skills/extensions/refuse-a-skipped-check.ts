import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { callDirectory, commandsInTheirDirectory } from './lib/call-cwd.ts';
import { executable, hasDoTask } from './lib/do-task.ts';
import { gitInvocation } from './lib/git-command.ts';
import { git, repositoryRoot } from './lib/repository.ts';
import { environmentOf, pipedCommands } from './lib/shell-words.ts';

type ToolCall = { toolName: string; input: Record<string, unknown> };
type Context = { cwd: string };
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(
    event: 'tool_call',
    handler: (event: ToolCall, context: Context) => ToolCallResult | Promise<ToolCallResult>,
  ): void;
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

/* simplified: reads the flag alone; a hook path changed by `git config`, `--config-env` or `GIT_CONFIG_*`
   passes; upgrade when an agent is seen to reach for one. */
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

const swapsTheHooks = (words: string[], args: string[]): boolean =>
  words
    .slice(0, words.length - args.length - 1)
    .some((word, index, options) => options[index - 1] === '-c' && /^core\.hookspath(=|$)/i.test(word));

const swappedHooksRefusal = (subcommand: string, check: string): string =>
  `\`-c core.hooksPath\` swaps the repository's git hooks out, so the ${subcommand} would go through without ${check}. Run it without the option; if something you were told rules the hook out, stop and say so.`;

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
      ? 'Run `pnpm install` in the worktree, which installs the hooks, then commit.'
      : "Install the repository's git hooks in the worktree, then commit.";
  return `This worktree has no pre-commit hook git can run (\`${hook}\`), so the commit would land without ${check}. ${how}`;
};

/* simplified: only `git push`, `git commit`, `./do`, `tsc` and `vp` are watched when piped; a check run behind `pnpm exec` or `npx` passes; upgrade when a session is seen to hide a failure that way. */
const PIPED_SUBCOMMANDS: Record<string, true> = { push: true, commit: true };
const PIPED_PROGRAMS: Record<string, true> = { do: true, tsc: true, vp: true };

const pipedRefusal = (command: string): string | undefined => {
  for (const found of pipedCommands(command)) {
    const { rest } = environmentOf(found[0] === 'do' ? found.slice(1) : found);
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

const notReadyYet =
  'A pull request is marked ready with `./do ready <pr>`, which checks the tree, CI on the head commit and the body first.';

const readyRefusal = (words: string[], cwd: string): string | undefined => {
  const pr = words.indexOf('pr');
  if (pr < 0 || words[pr + 1] !== 'ready' || words.includes('--undo')) return undefined;
  const root = repositoryRoot(cwd);
  return root !== undefined && hasDoTask(root, 'ready') ? notReadyYet : undefined;
};

const gitReason = (
  subcommand: string,
  args: string[],
  cwd: string,
  env: Record<string, string>,
  swapped: boolean,
): string | undefined => {
  if (subcommand === 'push')
    return swapped ? swappedHooksRefusal(subcommand, 'the pre-push hook') : pushRefusal(args);
  if (subcommand !== 'commit') return undefined;
  const root = repositoryRoot(cwd);
  const hasCheck = root !== undefined && hasDoTask(root, 'check');
  const check = hasCheck ? '`./do check`' : 'the pre-commit hook';
  if (swapped) return swappedHooksRefusal(subcommand, check);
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
    for (const { program, words, env, dir } of commandsInTheirDirectory(command, callDirectory(event.input, context.cwd))) {
      if (program === 'gh') {
        const reason = readyRefusal(words, dir);
        if (reason !== undefined) return { block: true, reason };
        continue;
      }
      if (program !== 'git') continue;
      const invocation = gitInvocation(words, dir);
      if (invocation === undefined) continue;
      const { subcommand, args, cwd } = invocation;
      const reason = gitReason(subcommand, args, cwd, env, swapsTheHooks(words, args));
      if (reason !== undefined) return { block: true, reason };
    }
    return undefined;
  });
}
