import { existsSync, globSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Message = { role?: string; content?: unknown };
type Context = {
  agent?: { kind?: string };
  ui?: { notify?: (text: string, level: string) => void };
};
export type ContextResult = { messages: Message[] } | undefined;
export type Extension = {
  on(event: 'session_start', handler: (event: unknown, context: Context) => void): void;
  on(event: 'context', handler: (event: { messages: Message[] }, context: Context) => ContextResult): void;
};

const INBOX_WAITING = 5;
const INBOX_OLDEST_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export const inboxReminder = (inboxText: string, now: Date): string | undefined => {
  const dates = [...inboxText.matchAll(/^## (\d{4}-\d{2}-\d{2})/gm)].map(([, date]) => date);
  if (dates.length === 0) return undefined;
  const oldest = dates.toSorted()[0];
  const days = Math.floor((now.getTime() - Date.parse(oldest)) / DAY_MS);
  if (dates.length < INBOX_WAITING && days < INBOX_OLDEST_DAYS) return undefined;
  return `${dates.length} lesson incidents are waiting, the oldest from ${oldest}: run /skill:lessons to assess them.`;
};

export const inboxes = (lessonsDirectory: string, home: string): string[] => {
  const sources = join(lessonsDirectory, 'sources');
  const patterns = existsSync(sources)
    ? readFileSync(sources, 'utf8').split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'))
    : [];
  const found = patterns.flatMap((pattern) => globSync(pattern.replace(/^~(?=\/)/, home)));
  return [join(lessonsDirectory, 'inbox.md'), ...found].filter((file) => existsSync(file));
};

export const captureTest = (skillText: string): string => {
  const test = /^### When to capture\n+([\s\S]*?)\n+#/m.exec(skillText)?.[1];
  if (test === undefined) throw new Error('skills/lessons/SKILL.md has no "### When to capture" section');
  return test;
};

export default function lessons(pi: Extension): void {
  /* shortcut: a named profile (`omp --profile`) keeps its agent directory elsewhere, so its sessions read and point
     at the default one; resolve the active directory once a profile is used for real work. */
  const agentDirectory = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), '.omp', 'agent');
  const lessonsDirectory = join(agentDirectory, 'lessons');
  const inbox = join(lessonsDirectory, 'inbox.md');
  const note = {
    role: 'user',
    content: [
      {
        type: 'text',
        text: `<system-reminder>${captureTest(readFileSync(join(import.meta.dirname, '..', 'skills', 'lessons', 'SKILL.md'), 'utf8'))} Write it to \`${inbox}\` as skill://lessons says. Otherwise, say nothing about this reminder.</system-reminder>`,
      },
    ],
  };

  pi.on('session_start', (_event, context) => {
    if (context.agent?.kind === 'sub') return;
    const waiting = inboxes(lessonsDirectory, homedir()).map((file) => readFileSync(file, 'utf8')).join('\n');
    const reminder = inboxReminder(waiting, new Date());
    if (reminder !== undefined) context.ui?.notify?.(reminder, 'info');
  });

  pi.on('context', (event, context) => {
    if (context.agent?.kind === 'sub' || !event.messages.some((message) => message.role === 'user')) return undefined;
    return { messages: [...event.messages, note] };
  });
}
