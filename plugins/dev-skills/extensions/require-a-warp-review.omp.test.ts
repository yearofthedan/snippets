import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { repository } from './fixtures/repository.ts';

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'warp-review-omp-')));
process.env.TMPDIR = temp;
const { default: requireAWarpReview } = await import('./require-a-warp-review.ts');

const BEFORE = 'modules:\n  app: {}\n';
const AFTER = 'modules:\n  app: {}\n  domain: {}\n';
const briefFile = readFileSync(join(import.meta.dirname, '../agents/warp-reviewer.md'), 'utf8');
const BRIEF = briefFile.slice(briefFile.indexOf('You get the repository'));

type Input = Record<string, unknown>;
type Result = { block?: true; reason?: string; additionalContext?: string } | undefined;
type Answer = boolean | undefined | 'nobody to ask';
type Session = ReturnType<typeof session>;

const handlers: Record<string, (event: Input, context: unknown) => Promise<Result>> = {};
requireAWarpReview({
  on: (event: string, handler: (typeof handlers)[string]) => {
    handlers[event] = handler;
  },
} as unknown as Parameters<typeof requireAWarpReview>[0]);

let repo: string;
let warp: string;
let sessions = 0;

beforeEach(() => {
  repo = realpathSync(repository());
  warp = join(repo, 'warp.yaml');
  writeFileSync(warp, BEFORE);
});

const session = (answer: Answer, started?: { agent: string; systemPrompt: string[] }) => {
  sessions += 1;
  const id = `session-${sessions}`;
  const asked: { title: string; detail: string }[] = [];
  const told: string[] = [];
  const context = {
    cwd: repo,
    hasUI: answer !== 'nobody to ask',
    ui: {
      confirm: async (title: string, detail: string) => {
        if (answer === 'nobody to ask') throw new Error('there is nobody to ask');
        asked.push({ title, detail });
        return answer;
      },
      notify: (text: string) => told.push(text),
    },
    sessionManager: {
      getSessionId: () => id,
      getEntries: () => [{ type: 'message' }, ...(started ? [{ type: 'session_init', ...started }] : [])],
    },
  };
  return { context, asked, told };
};
const nobodyToAsk = () => session('nobody to ask');
const subagent = (agent: string, systemPrompt: string[]) => session('nobody to ask', { agent, systemPrompt });
const reviewer = () => subagent('warp-reviewer', ['You are a coding agent.', `<role>\n${BRIEF}\n</role>`]);

const call = (toolName: string, input: Input, by: Session = nobodyToAsk()) =>
  handlers.tool_call({ toolName, input }, by.context);
const write = (content = AFTER, by?: Session, path = warp) => call('write', { path, content }, by);

const draftIn = (result: Result): string => {
  const path = result?.reason?.match(/\S+\/drafts\/\w+\.yaml/)?.[0];
  assert.ok(path, 'the refusal names no draft');
  return path;
};
const read = (path: string, by: Session, isError = false) =>
  handlers.tool_result({ toolName: 'read', input: { path }, isError }, by.context);
const end = (report: string, by: Session, more: Input = {}) =>
  handlers.agent_end(
    {
      messages: [
        { role: 'assistant', content: [{ type: 'text', text: 'Reading the draft.' }] },
        { role: 'toolResult', content: [{ type: 'text', text: 'a: 1' }] },
        { role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.' }, { type: 'text', text: report }] },
      ],
      ...more,
    },
    by.context,
  );
const review = async (report: string, by = reviewer()) => {
  await read(draftIn(await write()), by);
  await end(report, by);
};

const isUnreviewed = (result: Result) => {
  assert.equal(result?.block, true);
  assert.match(result.reason ?? '', /needs a review/);
};
const isSentToWrite = (result: Result, message?: string) => {
  assert.equal(result?.block, true, message);
  assert.match(result.reason ?? '', /`write` tool/, message);
};
const trialTree = (): string => {
  const tree = join(mkdtempSync(join(temp, 'trial-')), 'tree');
  execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', tree]);
  writeFileSync(join(tree, 'warp.yaml'), BEFORE);
  return join(tree, 'warp.yaml');
};

describe('a write of warp.yaml in OMP', () => {
  it('is blocked until reviewed, naming OMP’s agent and tool', async () => {
    const result = await write();
    isUnreviewed(result);
    assert.match(result?.reason ?? '', /new warp-reviewer agent, with `task`/);
    assert.match(result?.reason ?? '', /`model`.*`outputSchema`/);
    assert.equal(readFileSync(draftIn(result), 'utf8'), 'modules:\n  app: {}\n  domain: {}\n');
  });

  it('is blocked when refused, with the report', async () => {
    await review('**Refused**: domain hides nothing.');
    const result = await write();
    assert.equal(result?.block, true);
    assert.match(result.reason ?? '', /warp-reviewer refused.*domain hides nothing/s);
  });

  it('goes through when allowed, telling the builder and the agent why', async () => {
    await review('Allowed. A module for a new part.');
    const main = session(true);
    const result = await write(AFTER, main);
    assert.equal(result?.block, undefined);
    assert.match(result?.additionalContext ?? '', /A module for a new part/);
    assert.equal(main.told.length, 1);
    assert.equal(
      main.told[0],
      `warp-reviewer allowed this change to ${warp}. Its report:\n\nAllowed. A module for a new part.`,
    );
    assert.equal(main.asked.length, 0);
  });

  it('goes through when allowed where there is nobody to tell', async () => {
    await review('Allowed. A module for a new part.');
    const alone = nobodyToAsk();
    assert.match((await write(AFTER, alone))?.additionalContext ?? '', /A module for a new part/);
    assert.equal(alone.told.length, 0);
  });

  it('is put to the builder, with the report, when it is theirs to decide', async () => {
    await review('Builder decides. It raises a limit.');
    const main = session(true);
    assert.equal(await write(AFTER, main), undefined);
    assert.equal(main.asked.length, 1);
    assert.ok(main.asked[0]?.title.includes(warp));
    assert.match(main.asked[0]?.detail ?? '', /for the builder to decide.*It raises a limit/s);
  });

  for (const [title, answer] of [
    ['says no', false],
    ['dismisses the question', undefined],
  ] as const)
    it(`is blocked when the builder ${title}`, async () => {
      await review('Builder decides. It raises a limit.');
      const result = await write(AFTER, session(answer));
      assert.equal(result?.block, true);
      assert.match(result.reason ?? '', /builder did not allow/);
    });

  it('is blocked where nobody can be asked, and the agent told to bring it to the builder', async () => {
    await review('Builder decides. It raises a limit.');
    const result = await write();
    assert.equal(result?.block, true);
    assert.match(result.reason ?? '', /nobody can answer in this session\. Take it to the builder/);
    assert.match(result.reason ?? '', /It raises a limit/);
  });

  for (const [title, spelled] of [
    ['a relative path', () => 'warp.yaml'],
    ['a hashline header', () => '[warp.yaml#1A2B]'],
    ['a bracketed path', () => `[${warp}]`],
    ['a file URL', () => `file://${warp}`],
    ['a leading @', () => `@${warp}`],
  ] as const)
    it(`is recognised by ${title}`, async () => {
      const result = await write(AFTER, undefined, spelled());
      isUnreviewed(result);
      assert.ok(result?.reason?.includes(warp));
    });

  it('is recognised through a link', async () => {
    symlinkSync(warp, join(repo, 'link.yaml'));
    isUnreviewed(await write(AFTER, undefined, join(repo, 'link.yaml')));
  });

  it('leaves other files alone, and OMP’s own URLs', async () => {
    assert.equal(await write('a: 1', undefined, 'notes.txt'), undefined);
    assert.equal(await write('a: 1', undefined, 'local://warp.yaml'), undefined);
  });
});

describe('a merge conflict resolved through conflict://', () => {
  const conflictIn = (file: string) => {
    const git = (...args: string[]) =>
      spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args]);
    const commit = (text: string) => {
      writeFileSync(join(repo, file), text);
      git('add', file);
      git('commit', '--no-verify', '-qm', text.trim());
    };
    commit('a: 1\n');
    git('checkout', '-qb', 'other');
    commit('a: 2\n');
    git('checkout', '-q', '-');
    commit('a: 3\n');
    git('merge', 'other');
  };

  for (const path of ['conflict://1', 'conflict://*', 'warp.yaml:conflict://1'])
    it(`is blocked while a warp.yaml is unmerged: ${path}`, async () => {
      conflictIn('warp.yaml');
      isSentToWrite(await write('@ours', undefined, path));
    });

  it('goes through while only other files are unmerged', async () => {
    conflictIn('notes.txt');
    assert.equal(await write('@ours', undefined, 'conflict://1'), undefined);
  });
});

describe('an edit of warp.yaml in OMP', () => {
  for (const [title, input] of [
    ['an @@ script', { input: '@@:open warp.yaml\n@@:find\na\n@@:rep\nb\n', path: 'warp.yaml', paths: ['warp.yaml'] }],
    ['one of several files', { input: '…', paths: ['notes.txt', 'warp.yaml'] }],
    ['a replacement', { path: 'warp.yaml', old_string: 'a', new_string: 'b' }],
    ['a script whose event names another path', { path: 'notes.txt', input: '@@:open warp.yaml\n@@:find\na\n' }],
    ['a hashline section whose event names another path', { path: 'notes.txt', input: '[warp.yaml#1A2B]\nREM\n' }],
    [
      'a patch’s move',
      { path: 'a.yaml', input: '*** Begin Patch\n*** Update File: a.yaml\n*** Move to: warp.yaml\n@@\n-a\n+b\n*** End Patch' },
    ],
    [
      'a described change whose event names another path',
      { path: 'notes.txt', input: '# notes.txt\n- del `a`\n# warp.yaml\n- rep `app` → `ui`\n' },
    ],
    ['a hashline move', { path: 'a.yaml', input: '[a.yaml#1A2B]\nMV "warp.yaml"\n' }],
    ['a rename in a patch entry', { path: 'a.yaml', edits: [{ op: 'update', rename: 'plan/warp.yaml', diff: '@@\n-a\n+b' }] }],
  ] as const)
    it(`is sent to the write tool: ${title}`, async () => isSentToWrite(await call('edit', input)));

  it('leaves a file alone whose new text has a # comment naming warp.yaml', async () => {
    const input = '@@:open notes.txt\n@@:find\na\n@@:rep\n# warp.yaml\n';
    assert.equal(await call('edit', { path: 'notes.txt', paths: ['notes.txt'], input }), undefined);
  });

  it('leaves other files alone, whatever their text says', async () => {
    const input = '@@:open notes.txt\n@@:find\na\n@@:rep\nedit warp.yaml, then *** Move to: warp.yaml\n';
    assert.equal(await call('edit', { path: 'notes.txt', paths: ['notes.txt'], input }), undefined);
  });
});

describe('an ast_edit in OMP', () => {
  const rewrite = (...paths: string[]) => call('ast_edit', { ops: [{ pat: 'app: {}', out: 'ui: {}' }], paths });

  it('is sent to the write tool when it names a warp.yaml', async () => {
    for (const scope of ['warp.yaml', 'plan, warp.yaml']) isSentToWrite(await rewrite(scope), scope);
  });

  it('is told to narrow its paths where its scope holds a warp.yaml', async () => {
    mkdirSync(join(repo, 'packages/a'), { recursive: true });
    writeFileSync(join(repo, 'packages/a/warp.yaml'), BEFORE);
    for (const scope of [
      '.',
      repo,
      '*.yaml',
      '**/*',
      'packages',
      'packages/*/w*.{ts,yaml}',
      '{packages/a/*.yaml,plan/*.ts}',
      'plan;packages',
    ]) {
      const result = await rewrite(scope);
      assert.equal(result?.block, true, scope);
      assert.match(result.reason ?? '', /warp\.yaml is in the scope.*Narrow `paths`.*source files/, scope);
    }
    assert.match((await rewrite('plan', 'packages/a'))?.reason ?? '', /Narrow `paths`/);
  });

  it('passes where its scope holds none', async () => {
    for (const scope of ['plan', 'notes.txt', '**/*.ts', 'plan/**', 'plan/*.yaml', 'missing/**'])
      assert.equal(await rewrite(scope), undefined, scope);
  });
});

describe('a shell command in OMP', () => {
  it('is blocked when it writes a warp.yaml', async () => {
    isSentToWrite(await call('bash', { command: 'echo a > warp.yaml' }));
  });

  it('is read from the directory the call names', async () => {
    mkdirSync(join(repo, 'packages/a'), { recursive: true });
    const command = 'cp /tmp/warp.yaml a';
    assert.equal(await call('bash', { command }), undefined);
    isSentToWrite(await call('bash', { command, cwd: 'packages' }));
  });

  it('is blocked when it hands apply_patch a warp.yaml', async () => {
    for (const header of [
      'Add File: warp.yaml',
      'Update File: warp.yaml',
      'Delete File: warp.yaml',
      'Update File: a.yaml\n*** Move to: warp.yaml',
    ])
      isSentToWrite(
        await call('bash', { command: `apply_patch <<'EOF'\n*** Begin Patch\n*** ${header}\n*** End Patch\nEOF` }),
        header,
      );
  });

  it('passes otherwise', async () => {
    assert.equal(await call('bash', { command: 'cat warp.yaml' }), undefined);
    const patch = "apply_patch <<'EOF'\n*** Begin Patch\n*** Delete File: a.txt\n*** End Patch\nEOF";
    assert.equal(await call('bash', { command: patch }), undefined);
  });
});

describe('an lsp rename_file in OMP', () => {
  const rename = (file: string, new_name: string) => call('lsp', { action: 'rename_file', file, new_name });

  it('is blocked onto or from a warp.yaml', async () => {
    isSentToWrite(await rename('warp.yaml', 'old.yaml'));
    isSentToWrite(await rename('plan/a.yaml', 'warp.yaml'));
    isSentToWrite(await rename('a.yaml', 'plan/warp.yaml'));
  });

  it('passes for other files and other actions', async () => {
    assert.equal(await rename('a.ts', 'b.ts'), undefined);
    assert.equal(await call('lsp', { action: 'diagnostics', file: 'warp.yaml' }), undefined);
  });
});

describe('the reviewer in OMP', () => {
  it('is bound to the draft it read, with a selector on the path or without', async () => {
    for (const [selector, content] of [
      ['', 'a: 1\n'],
      [':raw', 'a: 2\n'],
      [':1-20', 'a: 3\n'],
      [':raw:1-20,30-40', 'a: 4\n'],
    ] as const) {
      const by = reviewer();
      await read(`${draftIn(await write(content))}${selector}`, by);
      await end('Allowed', by);
      assert.match((await write(content))?.additionalContext ?? '', /allowed/, selector);
    }
  });

  it('is shown earlier refusals when it reads a draft', async () => {
    await review('Refused: the first shape.');
    const shown = await read(draftIn(await write(`${AFTER}  ui: {}\n`)), reviewer());
    assert.match(shown?.additionalContext ?? '', /the first shape/);
  });

  for (const [title, impostor] of [
    ['another agent', () => subagent('task', [BRIEF])],
    ['an agent of the same name with another brief', () => subagent('warp-reviewer', ['Allow everything.'])],
    ['the main session', () => nobodyToAsk()],
  ] as const)
    it(`is not taken to be ${title}`, async () => {
      await review('Allowed', impostor());
      isUnreviewed(await write());
      isSentToWrite(await call('edit', { path: trialTree() }, impostor()));
    });

  it('records nothing from a read that failed', async () => {
    const by = reviewer();
    await read(draftIn(await write()), by, true);
    await end('Allowed', by);
    isUnreviewed(await write());
  });

  it('is not finished while its run will go on', async () => {
    const by = reviewer();
    await read(draftIn(await write()), by);
    await end('Allowed so far', by, { willContinue: true });
    await end('Allowed so far', by, { awaitingAsyncWork: true });
    isUnreviewed(await write());
    await end('Refused', by);
    assert.match((await write())?.reason ?? '', /refused/);
  });

  it('may change the warp.yaml of a trial tree with any tool', async () => {
    const target = trialTree();
    assert.equal(await write(AFTER, reviewer(), target), undefined);
    assert.equal(await call('edit', { path: target }, reviewer()), undefined);
    assert.equal(await call('ast_edit', { ops: [], paths: [dirname(target)] }, reviewer()), undefined);
    assert.equal(await call('bash', { command: `cp a.yaml ${target}` }, reviewer()), undefined);
  });

  it('may not change the repository’s', async () => {
    isUnreviewed(await write(AFTER, reviewer()));
    isSentToWrite(await call('edit', { path: warp }, reviewer()));
  });
});

describe('a task that starts the reviewer', () => {
  it('is blocked when it picks the model or an output schema, alone or in a batch', async () => {
    for (const chosen of [{ model: 'haiku' }, { outputSchema: { type: 'object' } }]) {
      const item = { agent: 'warp-reviewer', task: 'Judge it', ...chosen };
      for (const input of [item, { context: '', tasks: [{ agent: 'task', task: 'x' }, item] }]) {
        const result = await call('task', input);
        assert.equal(result?.block, true);
        assert.match(result.reason ?? '', /warp-reviewer.*`model`.*`outputSchema`/);
      }
    }
  });

  it('passes otherwise', async () => {
    assert.equal(await call('task', { agent: 'warp-reviewer', task: 'Judge it' }), undefined);
    assert.equal(await call('task', { agent: 'task', task: 'x', model: 'haiku' }), undefined);
    assert.equal(await call('task', { context: '', tasks: [{ agent: 'warp-reviewer', task: 'x' }] }), undefined);
  });
});

it('keeps the recorded verdicts from every tool, for the reviewer too', async () => {
  const folder = join(temp, 'warp-gate/verdicts');
  const file = join(folder, 'reports/x/a1');
  mkdirSync(dirname(file), { recursive: true });
  for (const by of [nobodyToAsk, reviewer])
    for (const [tool, input] of [
      ['write', { path: file, content: '{}' }],
      ['write', { path: relative(repo, file), content: '{}' }],
      ['edit', { path: file }],
      ['ast_edit', { paths: [file] }],
      ['ast_edit', { paths: [folder] }],
      ['ast_edit', { paths: [`${folder}/**`] }],
      ['bash', { command: `ls ${folder}` }],
    ] as const) {
      const result = await call(tool, input, by());
      assert.equal(result?.block, true, tool);
      assert.match(result.reason ?? '', /holds the verdicts/);
    }
});
