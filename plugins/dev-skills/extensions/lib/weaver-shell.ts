import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { gitInvocation } from './git-command.ts';

const DECLINED = 90;
const HALF_DONE = 91;

export type Operation = 'move-file' | 'move-directory' | 'delete-file';
export type Ran = { verb: string; operation: Operation; ok: boolean; output: string };
type Step = { operation: Operation; source: string; destination?: string };
type Asked = { verb: string; globals: string[]; args: string[]; operands: string[] };

const CODE = /\.(m|c)?(t|j)sx?$/;
const SKIP_DIRS: Record<string, true> = { node_modules: true, '.git': true, dist: true };
const ALLOWED_FLAGS: Record<string, Record<string, true>> = {
  mv: {},
  'git mv': {},
  rm: { '-f': true },
  'git rm': { '-f': true, '-q': true },
};

const isDirectory = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

const containsCode = (dir: string, budget = { left: 2000 }): boolean => {
  for (const name of readdirSync(dir)) {
    if (budget.left-- <= 0) return false;
    if (CODE.test(name)) return true;
    const path = join(dir, name);
    if (!Object.hasOwn(SKIP_DIRS, name) && !isLink(path) && isDirectory(path) && containsCode(path, budget)) return true;
  }
  return false;
};

const weaverRoot = (from: string): string | undefined => {
  for (let at = from; ; at = dirname(at)) {
    if (existsSync(join(at, 'node_modules/.bin/weaver'))) return at;
    if (dirname(at) === at) return undefined;
  }
};

const real = (path: string): string => {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
};

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`);
};

const asked = (words: string[], cwd: string): Asked | string => {
  const invocation = words[0] === 'git' ? gitInvocation(words, cwd) : undefined;
  const verb = invocation === undefined ? (words[0] ?? '') : `git ${invocation.subcommand}`;
  if (!Object.hasOwn(ALLOWED_FLAGS, verb)) return 'not-mv-or-rm';
  const args = invocation?.args ?? words.slice(1);
  const operands: string[] = [];
  let endOfFlags = false;
  for (const arg of args) {
    if (!endOfFlags && arg === '--') endOfFlags = true;
    else if (!endOfFlags && arg.startsWith('-')) {
      if (!Object.hasOwn(ALLOWED_FLAGS[verb] ?? {}, arg)) return `flag ${arg}`;
    } else operands.push(resolve(invocation?.cwd ?? cwd, arg));
  }
  if (operands.length < (verb.endsWith('mv') ? 2 : 1)) return 'too-few-operands';
  return { verb, globals: words.slice(1, words.length - args.length - 1), args, operands };
};

const stepsFor = ({ verb, operands }: Asked): Step[] | string => {
  const steps: Step[] = [];
  if (operands.some(isLink)) return 'link';
  if (verb.endsWith('rm')) {
    for (const source of operands) {
      if (!existsSync(source)) return 'source-missing';
      if (isDirectory(source)) return 'delete-directory';
      if (!CODE.test(source)) return 'not-ts-js';
      steps.push({ operation: 'delete-file', source });
    }
    return steps;
  }
  const sources = operands.slice(0, -1);
  const target = operands.at(-1) as string;
  const intoDirectory = isDirectory(target);
  if (sources.length > 1 && !intoDirectory) return 'several-sources-not-into-a-directory';
  for (const source of sources) {
    if (!existsSync(source)) return 'source-missing';
    const destination = intoDirectory ? join(target, basename(source)) : target;
    if (existsSync(destination)) return 'destination-exists';
    if (!isDirectory(dirname(destination))) return 'destination-folder-missing';
    if (isDirectory(source)) {
      if (!containsCode(source)) return 'not-ts-js';
      steps.push({ operation: 'move-directory', source, destination });
    } else {
      if (!CODE.test(source) || !CODE.test(destination)) return 'not-ts-js';
      steps.push({ operation: 'move-file', source, destination });
    }
  }
  return steps;
};

const run = (command: string, args: string[], input?: string) => spawnSync(command, args, { encoding: 'utf8', input });

const weaver = ({ operation, source, destination }: Step, workspace: string) => {
  const params =
    destination === undefined ? { file: real(source) } : { oldPath: real(source), newPath: real(destination) };
  const bin = join(workspace, 'node_modules/.bin/weaver');
  const { status, stdout, stderr } = run(bin, [operation, JSON.stringify(params), '--workspace', workspace], '');
  return { ok: status === 0, output: `${stdout ?? ''}${stderr ?? ''}`.trim() };
};

const stage = (globals: string[], { source, destination }: Step): boolean => {
  const root = run('git', [...globals, 'rev-parse', '--show-toplevel']).stdout.trim();
  const git = (args: string[], input?: string) => run('git', [...globals, '-C', root, ...args], input);
  const from = relative(root, real(source));
  if (destination === undefined) return git(['rm', '--cached', '-q', '-f', '--', from]).status === 0;
  const to = relative(root, real(destination));
  const moved = git(['ls-files', '-s', '-z', '--', `:(literal)${from}`])
    .stdout.split('\0')
    .filter(Boolean)
    .map((entry) => {
      const [info = '', path = ''] = entry.split('\t');
      return `0 ${'0'.repeat(40)}\t${path}\0${info}\t${to}${path.slice(from.length)}\0`;
    });
  return git(['update-index', '-z', '--index-info'], moved.join('')).status === 0;
};

const asWritten = ({ verb, globals }: Asked, { source, destination }: Step): boolean => {
  const [program = '', subcommand] = verb.split(' ');
  const paths = destination === undefined ? [source] : [source, destination];
  const args = subcommand === undefined ? ['--', ...paths] : [...globals, subcommand, '--', ...paths];
  return spawnSync(program, args, { stdio: ['ignore', 'inherit', 'inherit'] }).status === 0;
};

const logPath = (): string => process.env.WEAVER_REWRITE_LOG ?? join(homedir(), '.omp/agent/weaver-rewrite.jsonl');
const log = (entry: Record<string, unknown>): void => {
  try {
    appendFileSync(logPath(), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {}
};

const main = (report: string, words: string[]): number => {
  const cwd = process.cwd();
  const toolCallId = process.env.PI_TOOL_CALL_ID;
  const decline = (reason: string): number => {
    if (reason !== 'not-mv-or-rm') log({ toolCallId, cwd, words, reason });
    return DECLINED;
  };

  const request = asked(words, cwd);
  if (typeof request === 'string') return decline(request);
  const steps = stepsFor(request);
  if (typeof steps === 'string') return decline(steps);
  const workspaces = steps.map(({ source }) => weaverRoot(dirname(source)));
  if (!workspaces.every((root) => root !== undefined)) return decline('no-weaver-in-project');
  const roots = workspaces.map(real);
  const outside = steps.some(({ source, destination = source }, index) =>
    [source, destination].some((path) => !inside(roots[index] as string, real(path))),
  );
  if (outside) return decline('outside-workspace');
  const { verb, globals, args } = request;
  const git = verb.startsWith('git ');
  if (git && run('git', [...globals, verb.slice(4), '-n', ...args]).status !== 0) return decline('git-would-refuse');

  let done = true;
  for (const [index, step] of steps.entries()) {
    const { ok, output } = weaver(step, roots[index] as string);
    const ran: Ran = { verb, operation: step.operation, ok, output };
    log({ toolCallId, cwd, words, operation: step.operation, ok });
    if (existsSync(dirname(report))) appendFileSync(report, `${JSON.stringify(ran)}\n`);
    if (ok) done = (!git || stage(globals, step)) && done;
    else {
      const untouched = existsSync(step.source) && (step.destination === undefined || !existsSync(step.destination));
      done = untouched && asWritten(request, step) && done;
    }
  }
  return done ? 0 : HALF_DONE;
};

if (import.meta.main) process.exitCode = main(process.argv[2] as string, process.argv.slice(3));
