import { appendFileSync, existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { callDirectory } from './lib/call-cwd.ts';
import { environmentOf, wordsPerCommand } from './lib/shell-words.ts';

// Runs a bash `mv` / `git mv` of a TS/JS file or directory as weaver move-file / move-directory, and
// `rm` / `git rm` of a TS/JS file as weaver delete-file, so the imports are fixed in the same call.
// A command line is split on its top-level `&&`, `;` and newlines; each part that is a plain move or
// delete is swapped for weaver, and every other part runs exactly as written. It never blocks.
// Every decision is logged to ~/.omp/agent/weaver-rewrite.jsonl.

type ToolCall = { toolName: string; toolCallId?: string; input: Record<string, unknown> };
type ToolResult = { toolName: string; toolCallId?: string; isError: boolean; input: Record<string, unknown> };
type Context = { cwd: string };
type CallResult = { input: Record<string, unknown> } | undefined;
type ResultResult = { additionalContext: string } | undefined;

export type Extension = {
  on(event: 'tool_call', handler: (event: ToolCall, context: Context) => CallResult): void;
  on(event: 'tool_result', handler: (event: ToolResult, context: Context) => ResultResult): void;
};

type Operation = 'move-file' | 'move-directory' | 'delete-file';
type Step = { operation: Operation; params: Record<string, string>; source: string };
export type Swap = { verb: string; steps: Step[]; command: string };
export type Pass = { verb: string; reason: string };
export type Plan = { command: string; swaps: Swap[]; passes: Pass[] };

const CODE = /\.(m|c)?(t|j)sx?$/;
const NOT_PLAIN = /[|<>`$*?[\]{}~()\\]/;
const SKIP_DIRS: Record<string, true> = { node_modules: true, '.git': true, dist: true };
const ALLOWED_FLAGS: Record<string, Record<string, true>> = {
  mv: {},
  'git mv': {},
  rm: { '-f': true },
  'git rm': { '-f': true, '-q': true },
};

const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

export const verbOf = (words: string[]): string | undefined => {
  const program = basename(words[0] ?? '');
  if (program === 'mv' || program === 'rm') return program;
  if (program === 'git' && (words[1] === 'mv' || words[1] === 'rm')) return `git ${words[1]}`;
  return undefined;
};

// Splits a command line into its top-level parts, keeping each part's text and the separator after it.
// Returns undefined when the line holds a heredoc, which this scanner does not read.
export const partsOf = (line: string): { text: string; separator: string }[] | undefined => {
  if (line.includes('<<')) return undefined;
  const parts: { text: string; separator: string }[] = [];
  let start = 0;
  let quote = '';
  let depth = 0;
  for (let at = 0; at < line.length; at += 1) {
    const character = line[at] as string;
    if (quote !== '') {
      if (character === '\\' && quote === '"') at += 1;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '\\') {
      at += 1;
      continue;
    }
    if (character === "'" || character === '"') quote = character;
    else if (character === '(') depth += 1;
    else if (character === ')') depth -= 1;
    else if (depth === 0 && (character === ';' || character === '\n' || (character === '&' && line[at + 1] === '&'))) {
      const separator = character === '&' ? '&&' : character;
      parts.push({ text: line.slice(start, at), separator });
      at += separator.length - 1;
      start = at + 1;
    }
  }
  if (quote !== '' || depth !== 0) return undefined;
  parts.push({ text: line.slice(start), separator: '' });
  return parts;
};

const isDirectory = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

const containsCode = (dir: string, budget = { left: 2000 }): boolean => {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return false;
  }
  for (const name of names) {
    if (budget.left-- <= 0) return false;
    if (CODE.test(name)) return true;
    const path = join(dir, name);
    if (!Object.hasOwn(SKIP_DIRS, name) && isDirectory(path) && containsCode(path, budget)) return true;
  }
  return false;
};

const weaverRoot = (from: string): string | undefined => {
  for (let at = from; ; at = dirname(at)) {
    if (existsSync(join(at, 'node_modules/.bin/weaver'))) return at;
    if (dirname(at) === at) return undefined;
  }
};

// Weaver compares real paths, so `/tmp/x` (a link to `/private/tmp/x`) has to reach it as the real one.
// A path that does not exist yet is made real through its nearest existing parent.
const real = (path: string): string => {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(real(parent), basename(path));
};

const inside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`);
};

// Reads one part as a plain move or delete: its verb, and its operands resolved against `dir`.
export const plainCommand = (
  text: string,
  dir: string,
): { verb: string; operands: string[] } | { verb?: string; reason: string } => {
  const found = wordsPerCommand(text);
  if (found.length !== 1) return { reason: 'not-a-single-command' };
  const { env, rest: words } = environmentOf(found[0] as string[]);
  const verb = verbOf(words);
  if (verb === undefined) return { reason: 'not-mv-or-rm' };
  if (Object.keys(env).length > 0) return { verb, reason: 'env-assignment' };
  if (NOT_PLAIN.test(text.replace(/'[^']*'|"[^"$`\\]*"/g, ''))) return { verb, reason: 'not-plain' };
  const operands: string[] = [];
  let endOfFlags = false;
  for (const arg of words.slice(verb.startsWith('git') ? 2 : 1)) {
    if (!endOfFlags && arg === '--') endOfFlags = true;
    else if (!endOfFlags && arg.startsWith('-')) {
      if (!Object.hasOwn(ALLOWED_FLAGS[verb] ?? {}, arg)) return { verb, reason: `flag ${arg}` };
    } else operands.push(resolve(dir, arg));
  }
  if (operands.length < (verb.endsWith('mv') ? 2 : 1)) return { verb, reason: 'too-few-operands' };
  return { verb, operands };
};

const stepsFor = (verb: string, operands: string[]): Step[] | string => {
  const steps: Step[] = [];
  if (verb.endsWith('rm')) {
    for (const file of operands) {
      if (!existsSync(file)) return 'source-missing';
      if (isDirectory(file)) return 'delete-directory';
      if (!CODE.test(file)) return 'not-ts-js';
      steps.push({ operation: 'delete-file', params: { file }, source: file });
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
    if (isDirectory(source)) {
      if (!containsCode(source)) return 'not-ts-js';
      steps.push({ operation: 'move-directory', params: { oldPath: source, newPath: destination }, source });
    } else {
      if (!CODE.test(source) || !CODE.test(destination)) return 'not-ts-js';
      steps.push({ operation: 'move-file', params: { oldPath: source, newPath: destination }, source });
    }
  }
  return steps;
};

const weaverCommand = (steps: Step[]): { command: string } | { reason: string } => {
  const commands: string[] = [];
  for (const step of steps) {
    const found = weaverRoot(dirname(step.source));
    if (found === undefined) return { reason: 'no-weaver-in-project' };
    const workspace = real(found);
    const params = Object.fromEntries(Object.entries(step.params).map(([name, path]) => [name, real(path)]));
    if (!Object.values(params).every((path) => inside(workspace, path))) return { reason: 'outside-workspace' };
    const bin = join(workspace, 'node_modules/.bin/weaver');
    commands.push(`${quote(bin)} ${step.operation} ${quote(JSON.stringify(params))} --workspace ${quote(workspace)}`);
  }
  return { command: commands.join(' && ') };
};

// Plans the rewrite of a whole command line. `command` is the line to run: the original when nothing swapped.
export const plan = (line: string, cwd: string, skip: (source: string) => boolean = () => false): Plan => {
  const parts = partsOf(line);
  if (parts === undefined) {
    const mentions = wordsPerCommand(line).map(verbOf).filter((verb) => verb !== undefined);
    return { command: line, swaps: [], passes: mentions.map((verb) => ({ verb, reason: 'heredoc-or-unbalanced' })) };
  }
  const swaps: Swap[] = [];
  const passes: Pass[] = [];
  let dir = cwd;
  const out = parts.map(({ text, separator }) => {
    const words = wordsPerCommand(text);
    const first = words[0];
    if (words.length === 1 && first !== undefined && basename(first[0] ?? '') === 'cd' && first[1] !== undefined) {
      dir = NOT_PLAIN.test(first[1]) ? '' : resolve(dir, first[1]);
      return text + separator;
    }
    const read = plainCommand(text, dir || cwd);
    if ('reason' in read) {
      if (read.verb !== undefined) passes.push({ verb: read.verb, reason: read.reason });
      else for (const verb of words.map(verbOf).filter((v) => v !== undefined)) passes.push({ verb, reason: 'not-plain' });
      return text + separator;
    }
    if (dir === '') {
      passes.push({ verb: read.verb, reason: 'unresolved-cd' });
      return text + separator;
    }
    const steps = stepsFor(read.verb, read.operands);
    if (typeof steps === 'string') {
      passes.push({ verb: read.verb, reason: steps });
      return text + separator;
    }
    if (steps.some((step) => skip(step.source))) {
      passes.push({ verb: read.verb, reason: 'retry-after-weaver-error' });
      return text + separator;
    }
    const built = weaverCommand(steps);
    if ('reason' in built) {
      passes.push({ verb: read.verb, reason: built.reason });
      return text + separator;
    }
    const { command } = built;
    swaps.push({ verb: read.verb, steps, command });
    const lead = /^\s*/.exec(text)?.[0] ?? '';
    const trail = /\s*$/.exec(text)?.[0] ?? '';
    return `${lead}${command}${trail}${separator}`;
  });
  return { command: swaps.length === 0 ? line : out.join(''), swaps, passes };
};

const DOES: Record<Operation, string> = {
  'move-file': 'rewrites the imports that pointed at the old path',
  'move-directory': 'rewrites the imports that pointed into the old directory',
  'delete-file': 'removes the imports and re-exports that pointed at the file, so code that used them may now show type errors in the output',
};

export const note = (swaps: Swap[], failed: boolean): string => {
  const pairs = [...new Set(swaps.flatMap(({ verb, steps }) => steps.map((step) => `${verb}|${step.operation}`)))];
  const ran = pairs
    .map((pair) => {
      const [verb, operation] = pair.split('|') as [string, Operation];
      return `\`${verb}\` as \`weaver ${operation}\`, which also ${DOES[operation]}`;
    })
    .join('; and ');
  if (failed)
    return `Ran ${ran}. Weaver refused or a later part failed; the output above says which. Running the same \`${swaps[0]?.verb}\` again runs it as written.`;
  const staged = swaps.some(({ verb }) => verb.startsWith('git')) ? ' Weaver does not stage the change.' : '';
  return `Ran ${ran}. The output above includes weaver's JSON.${staged}`;
};

const logPath = (): string => process.env.WEAVER_REWRITE_LOG ?? join(homedir(), '.omp/agent/weaver-rewrite.jsonl');
const log = (entry: Record<string, unknown>): void => {
  try {
    appendFileSync(logPath(), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {}
};

export default function weaverRewrite(pi: Extension): void {
  const pending = new Map<string, Swap[]>();
  const failedSources = new Set<string>();

  pi.on('tool_call', (event, context) => {
    if (event.toolName !== 'bash') return undefined;
    const original = event.input.command;
    if (typeof original !== 'string') return undefined;
    const cwd = callDirectory(event.input, context.cwd);
    const planned = plan(original, cwd, (source) => failedSources.has(source));
    if (planned.swaps.length === 0 && planned.passes.length === 0) return undefined;
    log({
      toolCallId: event.toolCallId,
      cwd,
      command: original,
      rewritten: planned.swaps.length > 0 ? planned.command : undefined,
      swaps: planned.swaps.map(({ verb, steps }) => ({ verb, operations: steps.map((step) => step.operation) })),
      passes: planned.passes,
    });
    if (planned.swaps.length === 0) return undefined;
    if (event.toolCallId !== undefined) pending.set(event.toolCallId, planned.swaps);
    return { input: { ...event.input, command: planned.command } };
  });

  pi.on('tool_result', (event) => {
    if (event.toolCallId === undefined) return undefined;
    const swaps = pending.get(event.toolCallId);
    if (swaps === undefined) return undefined;
    pending.delete(event.toolCallId);
    log({ toolCallId: event.toolCallId, result: event.isError ? 'error' : 'ok' });
    if (event.isError) for (const swap of swaps) for (const step of swap.steps) failedSources.add(step.source);
    return { additionalContext: note(swaps, event.isError) };
  });
}
