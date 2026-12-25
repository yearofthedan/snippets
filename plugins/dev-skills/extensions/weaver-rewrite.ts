import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Operation, Ran } from './lib/weaver-shell.ts';

type Content = { type: string; text?: string };
type ToolCall = { toolName: string; toolCallId?: string; input: Record<string, unknown> };
type ToolResult = { toolName: string; toolCallId?: string; content?: Content[] };
type CallResult = { input: Record<string, unknown> } | undefined;
type ResultResult = { content: Content[]; additionalContext: string } | undefined;

export type Extension = {
  on(event: 'tool_call', handler: (event: ToolCall) => CallResult): void;
  on(event: 'tool_result', handler: (event: ToolResult) => ResultResult): void;
};

const FUNCTIONS = join(import.meta.dirname, 'lib/weaver-functions.sh');
const SCRIPT = join(import.meta.dirname, 'lib/weaver-shell.ts');

const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

const DOES: Record<Operation, string> = {
  'move-file': 'rewrites the imports that pointed at the old path',
  'move-directory': 'rewrites the imports that pointed into the old directory',
  'delete-file':
    'removes the imports and re-exports that pointed at the file, so code that used them may now show type errors in the output',
};

const note = (ran: Ran[]): string => {
  const said = new Set(
    ran.map(({ verb, operation, ok }) =>
      ok
        ? `Ran \`${verb}\` as \`weaver ${operation}\`, which also ${DOES[operation]}.`
        : `\`weaver ${operation}\` failed for a \`${verb}\`, so the imports were not fixed; the output says why.`,
    ),
  );
  if (ran.some(({ verb, ok }) => ok && verb.startsWith('git ')))
    said.add('The move or delete is staged; the import changes are not.');
  return [...said].join(' ');
};

export default function weaverRewrite(pi: Extension): void {
  const reports = new Map<string, string>();

  pi.on('tool_call', ({ toolName, toolCallId, input }) => {
    if (toolName !== 'bash' || toolCallId === undefined) return undefined;
    if (typeof input.command !== 'string' || !/\b(mv|rm)\b/.test(input.command)) return undefined;
    const report = join(mkdtempSync(join(tmpdir(), 'weaver-')), 'ran.jsonl');
    reports.set(toolCallId, report);
    return { input: { ...input, command: `. ${[FUNCTIONS, SCRIPT, report].map(quote).join(' ')}; ${input.command}` } };
  });

  pi.on('tool_result', ({ toolCallId = '', content = [] }) => {
    const report = reports.get(toolCallId);
    if (report === undefined) return undefined;
    reports.delete(toolCallId);
    const lines = existsSync(report) ? readFileSync(report, 'utf8').trim().split('\n') : [];
    rmSync(dirname(report), { recursive: true, force: true });
    if (lines.length === 0) return undefined;
    const ran = lines.map((line) => JSON.parse(line) as Ran);
    const text = `weaver:\n${ran.map(({ output }) => output).join('\n')}`;
    return { content: [...content, { type: 'text', text }], additionalContext: note(ran) };
  });
}
