import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { callDirectory, resolveCallCwd } from './lib/call-cwd.ts';
import { executable } from './lib/do-task.ts';
import { nearestDirectory, pathsOf, unwrapped } from './lib/edited-paths.ts';
import { repositoryRoot } from './lib/repository.ts';

type ToolResult = { toolName: string; isError: boolean; input: Record<string, unknown> };
type Context = { cwd: string };
type Result = { additionalContext: string } | undefined;

export type Extension = {
  on(event: 'tool_result', handler: (event: ToolResult, context: Context) => Result): void;
};

const WRITES: Record<string, true> = { edit: true, write: true, ast_edit: true };

const editedDirectory = (input: Record<string, unknown>, sessionCwd: string): string => {
  const cwd = callDirectory(input, sessionCwd);
  const [first] = pathsOf(input);
  return first === undefined ? cwd : nearestDirectory(resolveCallCwd(unwrapped(first), cwd));
};

const unchecked = (why: string): Result => ({ additionalContext: `warp did not check this edit: ${why}` });

const reported = (text: string): Result => {
  if (text.trim() === '') return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || !('additionalContext' in parsed))
    return unchecked(`\`./do warp diff\` printed something other than a report: ${text.trim().slice(0, 300)}`);
  const said = parsed.additionalContext;
  return typeof said === 'string' && said !== '' ? { additionalContext: said } : undefined;
};

/* shortcut: only a tool that writes one file is watched, so what a shell command or an eval cell writes arrives after the next edit; watch those too if a run is ever seen to slip by. */
export default function reportWarpFindings(pi: Extension): void {
  pi.on('tool_result', (event, context) => {
    if (event.isError || !Object.hasOwn(WRITES, event.toolName)) return undefined;
    const root = repositoryRoot(editedDirectory(event.input, context.cwd));
    if (root === undefined || !existsSync(join(root, 'warp.yaml'))) return undefined;
    if (!executable(join(root, 'do')))
      return unchecked('warp.yaml is here, but there is no runnable ./do to run it with.');
    const run = spawnSync(
      join(root, 'do'),
      ['warp', 'diff', 'HEAD', '--since-last-run', '--reporter', 'omp'],
      { cwd: root, encoding: 'utf8', timeout: 60_000 },
    );
    if (run.status !== 0) {
      const complaint = run.stderr?.trim() ?? '';
      return complaint !== ''
        ? { additionalContext: complaint }
        : unchecked(`\`./do warp diff\` exited with status ${run.status ?? run.signal} and printed no reason.`);
    }
    return reported(run.stdout ?? '');
  });
}
