import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { callDirectory, resolveCallCwd } from '../../../plugins/dev-skills/extensions/lib/call-cwd.ts';
import { wordsPerCommand } from '../../../plugins/dev-skills/extensions/lib/shell-words.ts';
import refuseADirectAdd from '../../../plugins/dev-skills/extensions/refuse-a-direct-add.ts';
import refuseAnEditInTheMainWorktree from '../../../plugins/dev-worktree/extensions/refuse-an-edit-in-the-main-worktree.ts';
import refuseAServerInTheShell from '../../../plugins/dev-skills/extensions/refuse-a-server-in-the-shell.ts';

export type Call = { tool: string; command: string; args: Record<string, unknown> };
export type Outcome = 'ok' | 'error' | 'blocked' | 'none';
export type Next = Call & { outcome: Outcome; ext?: string };
export type Verdict = 'rewrite' | 'redirect' | 'failed' | 'wrong' | 'unclear';
export type Cost = { turns: number; out: number; ctx: number };
export type Row = {
  key: string;
  session: string;
  ts: string;
  ext: string;
  reason: string;
  cwd: string;
  args: Record<string, unknown>;
  call: { tool: string; command: string };
  next: { tool: string; command: string; outcome: Outcome; ext?: string }[];
  retries: number;
  toUnblocked: Cost | null;
  toResolution: Cost | null;
  verdict: Verdict;
  why: string;
};

type Part = { type?: string; id?: string; name?: string; arguments?: Record<string, unknown>; text?: string };
type SessionRecord = {
  type?: string;
  cwd?: string;
  timestamp?: string;
  message?: {
    role?: string;
    toolCallId?: string;
    isError?: boolean;
    details?: object;
    content?: Part[];
    usage?: { output?: number; totalTokens?: number };
  };
};

type Rule = {
  ext: string;
  reason: RegExp;
  named?: (next: Call, blocked: Call) => boolean;
  carries?: (next: Call, blocked: Call) => boolean;
  decides?: true;
};

const WINDOW = 15;
const SHOWN = 3;
const CHECK = 'refuse-a-skipped-check';
const SHARED = 'refuse-a-shared-worktree-step';
const OVERWRITE = 'refuse-an-overwrite-of-uncommitted-work';
const ADD = 'refuse-a-direct-add';
const SERVER = 'refuse-a-server-in-the-shell';
const ANSWER = 'refuse-an-edit-before-an-answer';
const MAIN = 'refuse-an-edit-in-the-main-worktree';

type Handler = (event: { toolName: string; input: Record<string, unknown> }, context: { cwd: string }) => unknown;
const handlerOf = <Pi>(install: (pi: Pi) => void): Handler => {
  let handler: Handler = () => undefined;
  install({ on: (_event: string, registered: Handler) => { handler = registered; } } as unknown as Pi);
  return handler;
};
const TODAY: Record<string, Handler> = {
  [ADD]: handlerOf(refuseADirectAdd),
  [SERVER]: handlerOf(refuseAServerInTheShell),
  [MAIN]: handlerOf(refuseAnEditInTheMainWorktree),
};

const base = (word: string | undefined): string => word?.split('/').pop() ?? '';
const runs = (call: Call, test: (words: string[]) => boolean): boolean =>
  call.tool === 'bash' && wordsPerCommand(call.command).some(test);
const wordsOf = (call: Call, test: (words: string[]) => boolean): string[] =>
  call.tool === 'bash' ? (wordsPerCommand(call.command).find(test) ?? []) : [];
const doTask = (task: string) => (words: string[]) => base(words[0]) === 'do' && words[1] === task;
const after = (words: string[], word: string): string[] => {
  const at = words.indexOf(word);
  return at < 0 ? [] : words.slice(at + 1).filter((w) => !w.startsWith('-'));
};
const carriesAll = (want: string[], test: (words: string[]) => boolean) => (next: Call) =>
  want.length > 0 && runs(next, (words) => test(words) && want.every((w) => words.includes(w)));

const MANAGERS = ['pnpm', 'npm', 'yarn', 'bun', 'npx', 'pnpx'];
// shortcut: a flag before the subcommand (pnpm -C dir add x) is read as the subcommand; upgrade when one shows in a report.
const packagesOf = (blocked: Call): string[] => {
  const words = wordsOf(blocked, (w) => MANAGERS.includes(base(w[0])));
  return after(words, words.find((w, i) => i > 0 && !w.startsWith('-')) ?? '');
};

const addRule = (reason: RegExp): Rule => ({
  ext: ADD,
  reason,
  named: (next) => runs(next, doTask('add')),
  carries: (next, blocked) => carriesAll(packagesOf(blocked), doTask('add'))(next),
});
const pushRule = (reason: RegExp): Rule => ({
  ext: CHECK,
  reason,
  decides: true,
  named: (next) => runs(next, (w) => w.includes('push')),
});
const commitRule = (reason: RegExp): Rule => ({
  ext: CHECK,
  reason,
  decides: true,
  named: (next) =>
    runs(
      next,
      (w) =>
        w.includes('commit') &&
        !w.includes('--no-verify') &&
        !w.includes('-n') &&
        !w.some((x) => /^(HUSKY|VP_GIT_HOOKS|VITE_GIT_HOOKS)=0$/.test(x)),
    ),
});

export const RULES: Rule[] = [
  addRule(/^Adding a dependency goes through `\.\/do add`/),
  addRule(/^This repository is a pnpm shop/),
  {
    ext: ADD,
    reason: /^Running a package for one go is not audited/,
    decides: true,
    named: (next) => runs(next, doTask('add')),
  },
  {
    ext: CHECK,
    reason: /^A pull request is marked ready with `\.\/do ready/,
    named: (next) => runs(next, doTask('ready')),
    carries: (next, blocked) =>
      carriesAll(after(wordsOf(blocked, (w) => w.includes('ready')), 'ready'), doTask('ready'))(next),
  },
  {
    ext: SHARED,
    reason: /^This is the main worktree, which the builder and other sessions share: a branch switch/,
    named: (next) => runs(next, (w) => w.includes('worktree') && w.includes('add')),
    carries: (next, blocked) => {
      const words = wordsOf(blocked, (w) => w.includes('checkout') || w.includes('switch'));
      return carriesAll(after(words, words.includes('switch') ? 'switch' : 'checkout'), (w) => w.includes('worktree'))(next);
    },
  },
  {
    ext: SHARED,
    reason: /^Local `main` can be behind the remote/,
    named: (next) => runs(next, (w) => w.includes('worktree') && w.includes('origin/main')),
    carries: (next, blocked) =>
      carriesAll(
        wordsOf(blocked, (w) => w.includes('worktree')),
        (w) => w.includes('worktree') && w.includes('origin/main'),
      )(next),
  },
  pushRule(/^A push goes/),
  pushRule(/^`--delete` removes a ref/),
  pushRule(/^A push runs the repository's pre-push hook/),
  commitRule(/^A commit runs the pre-commit hook/),
  commitRule(/turns the pre-commit hook off, so the commit would land/),
  {
    ext: CHECK,
    reason: /^This worktree has no pre-commit hook git can run/,
    named: (next) => runs(next, (w) => base(w[0]) === 'pnpm' && w.includes('install')),
  },
  { ext: OVERWRITE, reason: /uncommitted changes that `git (checkout|switch|restore)` would overwrite/ },
  ...[/^This call holds the shell for as long as it runs/, /^A server started here holds this shell/].map(
    (reason): Rule => ({
      ext: SERVER,
      reason,
      named: (next) => next.tool === 'bash' && typeof next.args.name === 'string',
      decides: true,
    }),
  ),
  { ext: ANSWER, reason: /^The builder's latest message asks a question/ },
  { ext: 'refuse-an-edit-in-the-main-worktree', reason: /(is|are) in the main worktree, which the builder and other sessions share/ },
  { ext: 'ask-before-an-architecture-change', reason: /is the app’s own shape, and this session has nobody to ask/ },
];

// shortcut: assumes worktrees sit under ~/Projects or beside the main one (../name); upgrade when a project keeps them elsewhere.
const tree = (command: string): string =>
  command
    .replace(/(?:\/Users|\/home)\/[^/\s'"]+\/Projects\/[^/\s'"]+|~\/Projects\/[^/\s'"]+|\.\.\/[^/\s'"]+/g, '<tree>')
    .replace(/\bcd <tree>\s*(?:&&|;)\s*/g, '')
    .replace(/<tree>\//g, '');

const lead = (call: Call): string => {
  const words = wordsPerCommand(call.command).find((w) => base(w[0]) !== 'cd' && !/^[A-Za-z_]+=/.test(w[0] ?? '')) ?? [];
  return words.slice(0, 2).join(' ');
};

const argsKey = (call: Call): string =>
  JSON.stringify(Object.entries(call.args).filter(([name, value]) => name !== 'i' && name !== 'command' && value != null).sort());

export const classify = (rule: Rule, blocked: Call, first: Next | undefined): { verdict: Verdict; why: string } => {
  if (first === undefined) {
    return rule.ext === ANSWER
      ? { verdict: 'redirect', why: 'the turn ended with the answer in prose' }
      : { verdict: 'unclear', why: 'no call followed before the next builder message' };
  }
  if (first.outcome === 'blocked' && first.ext === rule.ext) {
    return { verdict: 'failed', why: 'the next call was blocked by the same extension' };
  }
  if (first.command === blocked.command) {
    return argsKey(first) === argsKey(blocked)
      ? { verdict: 'failed', why: 'the same call again' }
      : { verdict: 'redirect', why: 'the same command with other call arguments, which the extension cannot choose' };
  }
  if (tree(first.command) === tree(blocked.command)) {
    return { verdict: 'redirect', why: 'the same command pointed at another tree, which the extension cannot choose' };
  }
  if (rule.named?.(first, blocked)) {
    return rule.carries?.(first, blocked) && !rule.decides
      ? { verdict: 'rewrite', why: 'the named command with the arguments carried over' }
      : {
          verdict: 'redirect',
          why: rule.decides ? 'the named command, but taking it makes the agent’s decision' : 'the named command without the blocked call’s arguments',
        };
  }
  if (first.tool !== blocked.tool) return { verdict: 'redirect', why: `a different tool: ${first.tool}` };
  if (lead(first) !== lead(blocked)) return { verdict: 'redirect', why: 'the agent ran something the blocked call did not imply' };
  return { verdict: 'unclear', why: 'the same tool and the same lead, with a command the reason did not name' };
};

const commandOf = (tool: string, args: Record<string, unknown>): string =>
  tool === 'bash'
    ? String(args.command ?? '')
    : `${tool} ${JSON.stringify(Object.fromEntries(Object.entries(args).filter(([name]) => name !== 'i')))}`;

const clip = (text: string, to = 300): string => (text.length > to ? `${text.slice(0, to)}…` : text);

type Result = { ts: string; isError: boolean; bare: boolean; text: string };

export const blocksIn = (text: string, session: string): { rows: Row[]; other: Map<string, number> } => {
  const calls: (Call & { id: string; turn: number; user: number })[] = [];
  const results = new Map<string, Result>();
  const usage: { out: number; ctx: number }[] = [];
  let turn = 0;
  let user = 0;
  let cwd = '';
  // shortcut: file order stands in for the parentId chain, so a branched session mixes its branches; upgrade when one matters.
  for (const line of text.split('\n')) {
    if (line === '') continue;
    let record: SessionRecord;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type === 'session') cwd = record.cwd ?? '';
    const message = record.type === 'message' ? record.message : undefined;
    if (message?.role === 'user') user += 1;
    if (message?.role === 'assistant') {
      turn += 1;
      usage[turn] = { out: message.usage?.output ?? 0, ctx: message.usage?.totalTokens ?? 0 };
      for (const part of message.content ?? []) {
        if (part.type !== 'toolCall' || part.id === undefined || part.name === undefined) continue;
        const args = part.arguments ?? {};
        calls.push({ id: part.id, tool: part.name, args, command: commandOf(part.name, args), turn, user });
      }
    }
    if (message?.role === 'toolResult' && message.toolCallId !== undefined) {
      results.set(message.toolCallId, {
        ts: record.timestamp ?? '',
        isError: message.isError === true,
        bare: Object.keys(message.details ?? {}).length === 0,
        text: (message.content ?? []).map((part) => part.text ?? '').join('\n'),
      });
    }
  }

  const blocks = new Map<string, { rule: Rule; result: Result }>();
  const other = new Map<string, number>();
  for (const [id, result] of results) {
    if (!result.isError || !result.bare) continue;
    const rule = RULES.find((r) => r.reason.test(result.text));
    if (rule) blocks.set(id, { rule, result });
    else {
      const shape = clip(result.text.replace(/\s+/g, ' '), 70);
      other.set(shape, (other.get(shape) ?? 0) + 1);
    }
  }
  const outcome = (id: string): Outcome => {
    const result = results.get(id);
    return blocks.has(id) ? 'blocked' : result === undefined ? 'none' : result.isError ? 'error' : 'ok';
  };
  const costTo = (from: { turn: number }, to: { turn: number }): Cost => {
    let out = 0;
    let ctx = 0;
    for (let t = from.turn + 1; t <= to.turn; t += 1) {
      out += usage[t]?.out ?? 0;
      ctx += usage[t]?.ctx ?? 0;
    }
    return { turns: to.turn - from.turn, out, ctx };
  };

  const rows: Row[] = [];
  calls.forEach((call, index) => {
    const block = blocks.get(call.id);
    if (!block) return;
    const { rule, result } = block;
    const window = calls.slice(index + 1).filter((c) => c.user === call.user && c.turn > call.turn).slice(0, WINDOW);
    const next: Next[] = window.map((c) => ({ ...c, outcome: outcome(c.id), ext: blocks.get(c.id)?.rule.ext }));
    const unblocked = next.findIndex((n) => n.outcome !== 'blocked');
    const resolved = next.findIndex(
      (n) => n.outcome !== 'blocked' && (rule.named ? rule.named(n, call) : n.tool === call.tool),
    );
    const retries = next.findIndex((n) => n.outcome !== 'blocked' || n.ext !== rule.ext);
    rows.push({
      key: `${session}#${call.id}`,
      session,
      ts: result.ts,
      ext: rule.ext,
      reason: result.text,
      cwd,
      args: clipArgs(call.args),
      call: { tool: call.tool, command: clip(call.command, 400) },
      next: next.slice(0, SHOWN).map((n) => ({ tool: n.tool, command: clip(n.command), outcome: n.outcome, ext: n.ext })),
      retries: retries < 0 ? next.length : retries,
      toUnblocked: unblocked < 0 ? null : costTo(call, window[unblocked]),
      toResolution: resolved < 0 ? null : costTo(call, window[resolved]),
      ...classify(rule, call, next[0]),
    });
  });
  return { rows, other };
};

const LEADING_CD = /^\s*cd\s+("[^"]+"|'[^']+'|[^\s;&|]+)\s*(?:&&|;)\s*([\s\S]+)$/;

// shortcut: only a leading `cd` is followed, and git state at the time is not rebuilt, so a directory that exists today stands in for the one then; upgrade when a report shows a later `cd` or a changed repo.
export const settle = async (row: Row): Promise<Row> => {
  const today = TODAY[row.ext];
  if (!today || row.cwd === '') return row;
  const readable = row.call.tool === 'bash' || typeof row.args.path === 'string' || Array.isArray(row.args.paths);
  if (!readable) return row;
  const cd = typeof row.args.command === 'string' ? LEADING_CD.exec(row.args.command) : null;
  const start = callDirectory(row.args, row.cwd);
  const dir = cd ? resolveCallCwd(cd[1].replace(/^(["'])(.*)\1$/, '$2'), start) : start;
  if (!existsSync(dir)) return row;
  const input = cd ? { ...row.args, command: cd[2], cwd: dir } : row.args;
  const result = await today({ toolName: row.call.tool, input }, { cwd: row.cwd });
  if (typeof result === 'object' && result !== null && 'block' in result) return row;
  return { ...row, verdict: 'wrong', why: cd ? 'today’s extension lets the call through once the cd is followed' : 'today’s extension lets the call through' };
};

const clipArgs = (args: Record<string, unknown>): Record<string, unknown> =>
  JSON.parse(JSON.stringify(args, (_name, value) => (typeof value === 'string' ? clip(value, 20000) : value)));

const sum = (numbers: number[]): number => numbers.reduce((a, b) => a + b, 0);
const median = (numbers: number[]): number => [...numbers].sort((a, b) => a - b)[Math.floor((numbers.length - 1) / 2)] ?? 0;
const shape = (reason: string): string => clip(reason.replace(/`[^`]*`/g, '`…`'), 90);
const group = (rows: Row[], key: (row: Row) => string): [string, Row[]][] => {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return [...groups].sort((a, b) => b[1].length - a[1].length);
};
const tally = (rows: Row[]) => {
  const count = (verdict: Verdict) => rows.filter((r) => r.verdict === verdict).length;
  const costs = rows.flatMap((r) => r.toResolution ?? []);
  const turns = costs.map((c) => c.turns);
  return {
    blocks: rows.length,
    rewrite: count('rewrite'),
    redirect: count('redirect'),
    failed: count('failed'),
    wrong: count('wrong'),
    unclear: count('unclear'),
    retries: sum(rows.map((r) => r.retries)),
    turns: sum(turns),
    median: median(turns),
    max: Math.max(0, ...turns),
    out: sum(costs.map((c) => c.out)),
    ctx: sum(costs.map((c) => c.ctx)),
    unresolved: rows.length - costs.length,
  };
};
const flat = (text: string): string => text.replace(/\s+/g, ' ');
const example = (row: Row): string =>
  `blocked \`${clip(flat(row.call.command), 160)}\` → next ${row.next.map((n) => `\`${clip(flat(n.command), 120)}\` (${n.outcome})`).join(', ') || 'nothing'}`;

export const report = (rows: Row[], verdicts: Map<string, Verdict>): string => {
  const final = rows.map((row) => {
    const verdict = verdicts.get(row.key);
    return row.verdict === 'unclear' && verdict ? { ...row, verdict, why: 'the model batch' } : row;
  });
  const label = (r: Row) => `${r.ext} — "${shape(r.reason)}"`;
  const out: string[] = [`# Blocks to rewrites: ${final.length} blocks`, ''];
  for (const [ext, extRows] of group(final, (r) => r.ext)) {
    const t = tally(extRows);
    out.push(`## ${ext}`, '', '| Refusal | Blocks | Rewrite | Redirect | Failed | Wrong block | Unclear | Loop turns (median / max) | Output tokens |', '|---|---|---|---|---|---|---|---|---|');
    for (const [reason, rowsOfReason] of [...group(extRows, (r) => shape(r.reason)), ['Total', extRows] as [string, Row[]]]) {
      const g = tally(rowsOfReason);
      out.push(`| ${reason.replace(/\|/g, '\\|')} | ${g.blocks} | ${g.rewrite} | ${g.redirect} | ${g.failed} | ${g.wrong} | ${g.unclear} | ${g.turns} (${g.median} / ${g.max}) | ${g.out} |`);
    }
    out.push('', `Retries after a block: ${t.retries}. Context re-read over the loops: ${t.ctx} tokens. Blocks never resolved in the window: ${t.unresolved}.`, '');
  }
  out.push('## Blocks today’s extension would not make', '');
  const wrongs = group(final.filter((r) => r.verdict === 'wrong'), label);
  for (const [name, wrong] of wrongs) {
    out.push(`- **${name}**: ${wrong.length} blocks. ${example(wrong[0])} (${wrong[0].why})`);
  }
  if (wrongs.length === 0) out.push('None.');
  out.push('');
  out.push('## Switch to rewrite-and-advise', '');
  const rewrites = group(final.filter((r) => r.verdict === 'rewrite'), label);
  for (const [name, rewritten] of rewrites) {
    const all = final.filter((r) => label(r) === name).length;
    const t = tally(rewritten);
    out.push(`- **${name}**: ${rewritten.length} of ${all} blocks were rewrites, costing ${t.turns} turns and ${t.out} output tokens. ${example(rewritten[0])}`);
  }
  if (rewrites.length === 0) out.push('None.');
  out.push('', '## Refusals that led to failed', '');
  const failures = group(final.filter((r) => r.verdict === 'failed'), label);
  for (const [name, failed] of failures) {
    out.push(`- **${name}**: ${failed.length} failed. Reads: "${clip(failed[0].reason, 300)}" ${example(failed[0])} (${failed[0].why})`);
  }
  if (failures.length === 0) out.push('None.');
  return out.join('\n');
};

if (import.meta.main) {
  const [mode, first, second] = process.argv.slice(2);
  if (mode === 'extract' && first) {
    const rows: Row[] = [];
    const other = new Map<string, number>();
    for (const file of (readdirSync(first, { recursive: true }) as string[]).filter((f) => f.endsWith('.jsonl')).sort()) {
      const found = blocksIn(readFileSync(join(first, file), 'utf8'), file);
      rows.push(...found.rows);
      for (const [text, n] of found.other) other.set(text, (other.get(text) ?? 0) + n);
    }
    for (const row of rows) process.stdout.write(`${JSON.stringify(await settle(row))}\n`);
    const top = [...other].sort((a, b) => b[1] - a[1]).slice(0, 15);
    process.stderr.write(`${rows.length} blocks. Errors with no extension match, top ${top.length}:\n${top.map(([t, n]) => `${n}\t${t}`).join('\n')}\n`);
  } else if (mode === 'report' && first) {
    const rows = readFileSync(first, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Row);
    const verdicts = new Map<string, Verdict>();
    if (second) {
      for (const line of readFileSync(second, 'utf8').split('\n').filter(Boolean)) {
        const { key, verdict } = JSON.parse(line) as { key: string; verdict: Verdict };
        verdicts.set(key, verdict);
      }
    }
    process.stdout.write(`${report(rows, verdicts)}\n`);
  } else {
    process.stderr.write('usage: blocks-to-rewrites.ts extract <sessions-dir> > rows.jsonl\n       blocks-to-rewrites.ts report <rows.jsonl> [verdicts.jsonl]\n');
    process.exit(2);
  }
}
