import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lessons, { type ContextResult, type Extension, type Message, captureTest, inboxes, inboxReminder } from './lessons.ts';

type Handler = (event: { messages: Message[] }, context: { agent: { kind: string } }) => unknown;

const contextHandler = (kind = 'main') => {
  const handlers = new Map<string, Handler>();
  const recorder = { on: (event: string, handler: Handler) => handlers.set(event, handler) };
  /* simplified: the recorder stands in for OMP's overloaded `on`, which one plain function cannot satisfy for TypeScript, so its handlers are untyped; upgrade when a second extension needs a shared fake. */
  lessons(recorder as unknown as Extension);
  return (messages: Message[]) => handlers.get('context')?.({ messages }, { agent: { kind } }) as ContextResult;
};

const text = (value: string) => [{ type: 'text', text: value }];

describe('the capture note', () => {
  it('follows everything else in the request, leaving what came before byte-identical for the cache', () => {
    const messages = [
      { role: 'user', content: text('build it') },
      { role: 'assistant', content: text('reading the parser') },
      { role: 'toolResult', content: text('parser.ts') },
    ];
    const result = contextHandler()(messages);
    assert.deepEqual(result?.messages.slice(0, messages.length), messages);
    assert.equal(result?.messages.length, messages.length + 1);
    assert.match(JSON.stringify(result?.messages.at(-1)), /^\{"role":"user".*<system-reminder>.*lessons\/inbox\.md.*<\/system-reminder>/);
  });

  it("carries the skill's When to capture test, and nothing past it", () => {
    const note = JSON.stringify(contextHandler()([{ role: 'user', content: text('build it') }])?.messages.at(-1));
    assert.match(note, /Answer the builder first, then capture in the same turn when they stopped/);
    assert.match(note, /reported as checked was wrong\. Write it to/);
    assert.doesNotMatch(note, /### The entry/);
  });

  it('refuses to load when the skill has lost its When to capture section', () => {
    const skill = readFileSync(new URL('../skills/lessons/SKILL.md', import.meta.url), 'utf8');
    assert.throws(() => captureTest(skill.replace('### When to capture', '### Triggers')), /When to capture/);
  });

  it('leaves the conversation it was given unchanged', () => {
    const messages = [{ role: 'user', content: text('build it') }];
    const before = structuredClone(messages);
    contextHandler()(messages);
    assert.deepEqual(messages, before);
  });

  it('waits for a message from the builder', () => {
    assert.equal(contextHandler()([{ role: 'assistant', content: text('hello') }]), undefined);
  });

  it('stays out of a subagent’s conversation', () => {
    assert.equal(contextHandler('sub')([{ role: 'user', content: text('the brief') }]), undefined);
  });
});

describe('the assess reminder', () => {
  const now = new Date('2026-10-25T12:00:00Z');
  const inbox = (...dates: string[]) => dates.map((date) => `## ${date} · some-repo · #1\n- what happened\n`).join('\n');

  it('stays quiet below both thresholds', () => {
    assert.equal(inboxReminder(inbox('2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23'), now), undefined);
    assert.equal(inboxReminder(inbox('2026-10-19'), now), undefined);
    assert.equal(inboxReminder('', now), undefined);
  });

  it('speaks at five incidents waiting', () => {
    assert.match(
      inboxReminder(inbox('2026-10-21', '2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24'), now) ?? '',
      /^5 lesson incidents are waiting, the oldest from 2026-10-21/,
    );
  });

  it('speaks once the oldest incident is a week old', () => {
    assert.match(inboxReminder(inbox('2026-10-24', '2026-10-18'), now) ?? '', /the oldest from 2026-10-18/);
  });
});

describe('the inboxes to assess', () => {
  const machine = () => {
    const home = mkdtempSync(join(tmpdir(), 'lessons-'));
    const lessons = join(home, 'agent', 'lessons');
    mkdirSync(lessons, { recursive: true });
    return { home, lessons };
  };

  it("are only the agent's own inbox when there is no sources file", () => {
    const { home, lessons } = machine();
    writeFileSync(join(lessons, 'inbox.md'), '');
    assert.deepEqual(inboxes(lessons, home), [join(lessons, 'inbox.md')]);
  });

  it('add every file that a line of sources matches, with ~ as the home folder', () => {
    const { home, lessons } = machine();
    for (const change of ['a', 'b']) {
      mkdirSync(join(home, 'shared', change), { recursive: true });
      writeFileSync(join(home, 'shared', change, 'inbox.md'), '');
    }
    writeFileSync(join(lessons, 'sources'), '# other inboxes\n~/shared/*/inbox.md\n\n');
    assert.deepEqual(inboxes(lessons, home).toSorted(), [join(home, 'shared/a/inbox.md'), join(home, 'shared/b/inbox.md')]);
  });
});
