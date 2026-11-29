import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { join } from 'node:path';

type ToolResult = { toolName: string; isError: boolean };
type Context = { cwd: string };
type Result = { additionalContext: string } | undefined;

export type Extension = {
  on(event: 'tool_result', handler: (event: ToolResult, context: Context) => Result): void;
};

const WRITES: Record<string, true> = { edit: true, write: true, ast_edit: true };

const repositoryRoot = (cwd: string): string | undefined => {
  const run = spawnSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  const root = run.stdout?.trim() ?? '';
  return run.status === 0 && root !== '' ? root : undefined;
};

const runnable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

const reported = (text: string): Result => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || !('additionalContext' in parsed)) return undefined;
  const said = parsed.additionalContext;
  return typeof said === 'string' && said !== '' ? { additionalContext: said } : undefined;
};

/* shortcut: only a tool that writes one file is watched, so what a shell command or an eval cell writes arrives after the next edit; watch those too if a run is ever seen to slip by. */
export default function reportWarpFindings(pi: Extension): void {
  pi.on('tool_result', (event, context) => {
    if (event.isError || !Object.hasOwn(WRITES, event.toolName)) return undefined;
    const root = repositoryRoot(context.cwd);
    if (root === undefined || !existsSync(join(root, 'warp.yaml'))) return undefined;
    if (!runnable(join(root, 'do'))) return undefined;
    const run = spawnSync(
      join(root, 'do'),
      ['warp', 'diff', 'HEAD', '--since-last-run', '--reporter', 'omp'],
      { cwd: root, encoding: 'utf8', timeout: 60_000 },
    );
    if (run.status !== 0) {
      const complaint = run.stderr?.trim() ?? '';
      return complaint === '' ? undefined : { additionalContext: complaint };
    }
    return reported(run.stdout ?? '');
  });
}
