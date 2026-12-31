import { globSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, matchesGlob } from 'node:path';
import { callDirectory, resolveCallCwd } from './lib/call-cwd.ts';
import { unwrapped } from './lib/edited-paths.ts';
import { git, repositoryRoot } from './lib/repository.ts';
import { gateFor } from './lib/warp-gate.mjs';

type Input = Record<string, unknown>;
type Entry = { type: string; agent?: string; systemPrompt?: string[] };
type Message = { role?: string; content?: unknown };
type Context = {
  cwd: string;
  hasUI: boolean;
  ui: {
    confirm(title: string, detail: string): Promise<boolean | undefined>;
    notify(text: string, level: 'info'): void;
  };
  sessionManager: { getSessionId(): string; getEntries(): Entry[] };
};
type Block = { block: true; reason: string };
type Result = Block | { additionalContext: string } | undefined;
type RunEnd = { messages: Message[]; willContinue?: boolean; awaitingAsyncWork?: boolean };
type Decision =
  | {
      hookSpecificOutput: {
        permissionDecision?: 'deny' | 'ask';
        permissionDecisionReason: string;
        additionalContext?: string;
      };
      report?: string;
    }
  | undefined;

export type Extension = {
  on(event: 'tool_call', handler: (event: { toolName: string; input: Input }, context: Context) => Promise<Result>): void;
  on(
    event: 'tool_result',
    handler: (event: { toolName: string; input: Input; isError: boolean }, context: Context) => Promise<Result>,
  ): void;
  on(event: 'agent_end', handler: (event: RunEnd, context: Context) => Promise<void>): void;
};

const REVIEWER = 'warp-reviewer';
const BRIEF = readFileSync(join(import.meta.dirname, '..', 'agents', 'warp-reviewer.md'), 'utf8')
  .replace(/^---\n.*?\n---\n/s, '')
  .trim();

const decide = gateFor({
  reviewer: REVIEWER,
  startedWith: 'with `task` and neither `model` nor `outputSchema`',
  editedWith: 'the `write` tool',
});

const URL_OF_OMP = /^(?!file:)[a-z][a-z0-9+.-]*:\/\//i;
const CONFLICT_URL = /(^|:)conflict:\/\//i;
const READ_SELECTORS = /(:(raw|conflicts|img|L?\d[\dL.,+-]*|-\d[\dL.,+-]*))+$/i;
const FILE_NAMED_BY_A_SCRIPT =
  /^[ \t]*(?:(?:@@:open|\*\*\* (?:(?:Add|Update|Delete) File|Move to):|MV)[ \t]+(.+?)|(\[.+#[0-9A-Fa-f]{4}\]))[ \t\r]*$/gm;
const IS_CHANGES_IN_WORDS = /^\s*# +\S/;
const FILE_CHANGED_IN_WORDS = /^# +(\S.*?)[ \t\r]*$/gm;

const strings = (values: unknown[]): string[] => values.filter((value) => typeof value === 'string');
const fileAt = (path: string, cwd: string): string => resolveCallCwd(unwrapped(path.trimEnd()), cwd);
const isDirectory = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

const agentIn = ({ sessionManager }: Context): { agent_type?: string; agent_id?: string } => {
  const start = sessionManager.getEntries().findLast(({ type }) => type === 'session_init');
  const isReviewer = start?.agent === REVIEWER && start.systemPrompt?.join('\n').includes(BRIEF) === true;
  return isReviewer ? { agent_type: REVIEWER, agent_id: sessionManager.getSessionId() } : {};
};

const filesNamedBy = (script: string): string[] =>
  [...script.matchAll(IS_CHANGES_IN_WORDS.test(script) ? FILE_CHANGED_IN_WORDS : FILE_NAMED_BY_A_SCRIPT)].map(
    ([, path, header]) => (path ?? header ?? '').replace(/^(["'])(.*)\1$/, '$2'),
  );

const filesEditedBy = ({ path, paths, input, _input, edits }: Input): string[] => {
  const renames = Array.isArray(edits) ? edits.map((entry) => entry?.rename) : [];
  return [...strings([path, paths, renames].flat()), ...strings([input, _input]).flatMap(filesNamedBy)];
};

const filesRenamedBy = ({ action, file, new_name }: Input): string[] => {
  if (action !== 'rename_file' || typeof file !== 'string' || typeof new_name !== 'string') return [];
  return [file, new_name.includes('/') ? new_name : join(dirname(file), new_name)];
};

const scopesOf = ({ paths }: Input): string[] =>
  strings([paths].flat())
    .flatMap((scope) => [scope, ...scope.split(/[;,\s]+/)])
    .filter((scope) => scope !== '');

const globAt = (scope: string): number => scope.search(/[*?[{]/);
const baseOf = (scope: string): string =>
  globAt(scope) === -1 ? scope : scope.slice(0, scope.lastIndexOf('/', globAt(scope)) + 1) || '.';

const warpYamlsIn = (scope: string, cwd: string): string[] => {
  const base = fileAt(baseOf(scope), cwd);
  const isAcrossFolders = /\{[^}]*\//.test(scope);
  if (!isDirectory(base)) return [];
  if (globAt(scope) !== -1 && !isAcrossFolders && !matchesGlob('warp.yaml', basename(scope))) return [];
  return globSync('**/warp.yaml', { cwd: base, exclude: ['**/node_modules/**', '**/.git/**'] }).map((path) => join(base, path));
};

const unmergedWarpYaml = (cwd: string): string | undefined => {
  const root = repositoryRoot(cwd);
  if (root === undefined) return undefined;
  const unmerged = git(root, ['diff', '--name-only', '--diff-filter=U']).out.split('\n');
  const found = unmerged.find((path) => basename(path) === 'warp.yaml');
  return found && join(root, found);
};

const startsTheReviewerItsOwnWay = (input: Input): boolean =>
  [input, input.tasks].flat().some((item) => item?.agent === REVIEWER && Boolean(item.model || item.outputSchema));

const textOf = ({ content }: Message): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.filter(({ type }) => type === 'text').map(({ text }) => text).join('\n')
      : '';

const block = (reason: string): Block => ({ block: true, reason });

/* shortcut: a warp.yaml changed by an eval cell, a script, an lsp code action, a shell command the gate doesn't know
   (such as `git apply` or `rm`), a rename of a folder that holds it, or a write to another host over ssh:// isn't seen;
   gate one of those once a session is seen to change a warp.yaml that way. */
export default function requireAWarpReview(pi: Extension): void {
  pi.on('tool_call', async ({ toolName, input }, context) => {
    const cwd = callDirectory(input, context.cwd);
    const ask = (tool_name: string, tool_input: Input): Decision =>
      decide({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd, ...agentIn(context) });
    const refusalToEdit = (paths: string[]): Decision => {
      for (const path of paths.filter((it) => !URL_OF_OMP.test(it))) {
        const refusal = ask('Edit', { file_path: fileAt(path, cwd) });
        if (refusal) return refusal;
      }
      return undefined;
    };

    const answered = async (decision: Decision, path = ''): Promise<Result> => {
      if (decision === undefined) return undefined;
      const { permissionDecision, permissionDecisionReason: reason, additionalContext } = decision.hookSpecificOutput;
      if (permissionDecision === 'deny') return block(reason);
      if (permissionDecision === 'ask') {
        if (!context.hasUI)
          return block(
            `This change needs the builder’s decision, and nobody can answer in this session. Take it to the builder, or return this message to whoever started you. Repeating the same write in a session where the builder can answer will ask them.\n\n${reason}`,
          );
        const isAllowed = await context.ui.confirm(`Change ${path}?`, reason);
        return isAllowed === true ? undefined : block(`The builder did not allow this change to ${path}.`);
      }
      if (additionalContext === undefined) return undefined;
      if (context.hasUI)
        context.ui.notify(`${REVIEWER} allowed this change to ${path}. Its report:\n\n${decision.report}`, 'info');
      return { additionalContext };
    };

    switch (toolName) {
      case 'write': {
        const { path, content } = input;
        if (typeof path !== 'string' || typeof content !== 'string') return undefined;
        if (CONFLICT_URL.test(unwrapped(path))) {
          const unmerged = unmergedWarpYaml(cwd);
          return unmerged === undefined
            ? undefined
            : block(
                `${unmerged} is unmerged, and a conflict:// write to it can’t be reviewed. Write the whole file with the \`write\` tool, which has it reviewed first, and \`git add\` it. Then resolve the other files.`,
              );
        }
        if (URL_OF_OMP.test(unwrapped(path))) return undefined;
        const file_path = fileAt(path, cwd);
        return answered(ask('Write', { file_path, content }), file_path);
      }
      case 'edit':
        return answered(refusalToEdit(filesEditedBy(input)));
      case 'ast_edit': {
        const scopes = scopesOf(input);
        const refusal = refusalToEdit(scopes.map(baseOf));
        if (refusal) return answered(refusal);
        const inScope = scopes.flatMap((scope) => warpYamlsIn(scope, cwd)).find((path) => refusalToEdit([path]));
        return inScope === undefined
          ? undefined
          : block(
              `${inScope} is in the scope of this ast_edit, which could change it without a review. Narrow \`paths\`, for example to the source files. To change that file, write the whole of it with the \`write\` tool, which has it reviewed first.`,
            );
      }
      case 'lsp':
        return answered(refusalToEdit(filesRenamedBy(input)));
      case 'bash': {
        const { command } = input;
        if (typeof command !== 'string') return undefined;
        const patched = /\bapply_patch\b/.test(command) ? filesNamedBy(command) : [];
        return answered(refusalToEdit(patched) ?? ask('Bash', { command }));
      }
      case 'task':
        return startsTheReviewerItsOwnWay(input)
          ? block(
              `${REVIEWER} runs on the model its own definition names, and reports in its closing text. Start it with neither \`model\` nor \`outputSchema\`.`,
            )
          : undefined;
      default:
        return undefined;
    }
  });

  pi.on('tool_result', async ({ toolName, input, isError }, context) => {
    if (toolName !== 'read' || isError || typeof input.path !== 'string') return undefined;
    const file_path = fileAt(input.path.replace(READ_SELECTORS, ''), callDirectory(input, context.cwd));
    const shown = decide({
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      tool_input: { file_path },
      ...agentIn(context),
    })?.hookSpecificOutput.additionalContext;
    return shown === undefined ? undefined : { additionalContext: shown };
  });

  pi.on('agent_end', async ({ messages, willContinue, awaitingAsyncWork }, context) => {
    if (willContinue || awaitingAsyncWork) return;
    const closing = messages.findLast(({ role }) => role === 'assistant');
    decide({
      hook_event_name: 'SubagentStop',
      last_assistant_message: closing && textOf(closing),
      ...agentIn(context),
    });
  });
}
