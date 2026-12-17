// Baseline for weaver-rewrite: counts the bash calls in omp sessions that moved or deleted a TS/JS file
// (or a directory) with `mv`, `git mv`, `rm` or `git rm`, how many of them the rewriter could take
// (a single simple command), and the calls that followed in the same user turn and look like repair:
// a type check, a search for the old name, or an edit or read of another file.
// Usage: node weaver-rewrite-baseline.ts [sessions-dir]   (default ~/.omp/agent/sessions)
// The output quotes no session text, only counts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { partsOf, plainCommand } from './weaver-rewrite.ts';
import { wordsPerCommand } from './lib/shell-words.ts';

type Part = { type?: string; name?: string; arguments?: Record<string, unknown> };
type Call = { tool: string; command: string; args: Record<string, unknown>; user: number };

const WINDOW = 20;
const CODE = /\.(m|c)?(t|j)sx?$/;
const TYPECHECK = /\b(tsc|typecheck|type-check|check-types|get-type-errors|vue-tsc)\b/;

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : name.endsWith('.jsonl') ? [path] : [];
  });

const callsIn = (text: string): Call[] => {
  const calls: Call[] = [];
  let user = 0;
  for (const line of text.split('\n')) {
    if (!line.includes('"message"')) continue;
    let record: { type?: string; message?: { role?: string; content?: Part[] } };
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const message = record.type === 'message' ? record.message : undefined;
    if (message?.role === 'user') user += 1;
    if (message?.role !== 'assistant') continue;
    for (const part of message.content ?? []) {
      if (part.type !== 'toolCall' || part.name === undefined) continue;
      const args = part.arguments ?? {};
      calls.push({ tool: part.name, args, command: part.name === 'bash' ? String(args.command ?? '') : '', user });
    }
  }
  return calls;
};

const PROGRAMS: Record<string, true> = { mv: true, rm: true };
const touchesCode = (words: string[]): boolean => {
  const program = basename(words[0] ?? '');
  const git = program === 'git' && (words[1] === 'mv' || words[1] === 'rm');
  if (!git && !Object.hasOwn(PROGRAMS, program)) return false;
  return words.slice(git ? 2 : 1).some((word) => CODE.test(word) || (!word.startsWith('-') && !word.includes('.')));
};

const stems = (words: string[]): string[] =>
  words.filter((word) => CODE.test(word)).map((word) => basename(word).replace(CODE, ''));

const repairKind = (call: Call, oldStems: string[]): string | undefined => {
  const text = call.tool === 'bash' ? call.command : JSON.stringify(call.args);
  if (TYPECHECK.test(text)) return 'typecheck';
  const searches = call.tool === 'grep' || /\b(rg|grep|git grep)\b/.test(call.command);
  if (searches && oldStems.some((stem) => text.includes(stem))) return 'search';
  if (/edit|write|replace/.test(call.tool) || /\bsed -i\b/.test(call.command)) return 'edit';
  return undefined;
};

const dir = process.argv[2] ?? join(homedir(), '.omp/agent/sessions');
const counts: Record<string, number> = {};
const bump = (key: string, by = 1) => {
  counts[key] = (counts[key] ?? 0) + by;
};
// Statically, without the files (most are gone): a part is takeable when it is a plain move or delete
// whose operands are all TS/JS files (or, for a move, extensionless directories) outside /tmp.
const takeable = (text: string, cwd: string): { verb?: string; ok: boolean; why: string } => {
  const read = plainCommand(text, cwd);
  if ('reason' in read) return { verb: read.verb, ok: false, why: read.reason };
  const temp = read.operands.some((path) => /^\/(private\/)?tmp\//.test(path));
  if (temp) return { verb: read.verb, ok: false, why: 'tmp-path' };
  const move = read.verb.endsWith('mv');
  const code = read.operands.every((path, index) =>
    CODE.test(path) || (move && !basename(path).includes('.') && (index < read.operands.length - 1 || read.operands.length > 2 || true)),
  );
  if (!code) return { verb: read.verb, ok: false, why: 'not-ts-js' };
  if (!read.operands.some((path) => CODE.test(path)) && move) return { verb: read.verb, ok: true, why: 'directory-move' };
  return { verb: read.verb, ok: true, why: 'file' };
};

let sessions = 0;
for (const path of files(dir)) {
  const text = readFileSync(path, 'utf8');
  const cwd = /"type":"session"[^\n]*?"cwd":"([^"]*)"/.exec(text)?.[1] ?? '/';
  const calls = callsIn(text);
  let any = false;
  calls.forEach((call, index) => {
    if (call.tool !== 'bash') return;
    const hit = wordsPerCommand(call.command).find(touchesCode);
    if (hit === undefined) return;
    any = true;
    const verb = basename(hit[0] ?? '') === 'git' ? `git ${hit[1]}` : basename(hit[0] ?? '');
    const kind = verb.endsWith('mv') ? 'move' : 'delete';
    bump(`${kind}: bash calls`);
    const parts = partsOf(call.command);
    if (parts === undefined) {
      bump(`${kind}: call not split (heredoc)`);
      return;
    }
    let taken = 0;
    for (const part of parts) {
      const verdict = takeable(part.text, cwd);
      if (verdict.verb === undefined) continue;
      bump(`${kind}: part ${verdict.ok ? 'takeable' : 'passes'} (${verdict.why})`);
      if (verdict.ok) taken += 1;
    }
    if (taken === 0) return;
    bump(`${kind}: calls with a takeable part`);
    const oldStems = stems(hit.slice(1));
    let repairs = 0;
    for (const next of calls.slice(index + 1, index + 1 + WINDOW)) {
      if (next.user !== call.user) break;
      const repair = repairKind(next, oldStems);
      if (repair === undefined) continue;
      repairs += 1;
      bump(`${kind}: takeable calls, follow-up ${repair}`);
    }
    if (repairs > 0) bump(`${kind}: takeable calls followed by repair-like calls`);
  });
  if (any) sessions += 1;
}
console.log(`sessions with a move/delete of code: ${sessions}`);
for (const key of Object.keys(counts).sort()) console.log(`${String(counts[key]).padStart(6)}  ${key}`);
