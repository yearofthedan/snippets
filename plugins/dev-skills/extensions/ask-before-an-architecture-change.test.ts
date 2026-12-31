import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import askBeforeAnArchitectureChange, { type Extension } from './ask-before-an-architecture-change.ts';

type Handler = Parameters<Extension['on']>[1];

const handler = (): Handler => {
  let registered: Handler | undefined;
  const pi: Extension = {
    on: (_event, next) => {
      registered = next;
    },
  };
  askBeforeAnArchitectureChange(pi);
  if (registered === undefined) throw new Error('the extension registered no handler');
  return registered;
};

const asked: { title: string; detail?: string }[] = [];

const answering = (answer: boolean | undefined) => ({
  hasUI: true,
  ui: {
    confirm: async (title: string, detail?: string) => {
      asked.push({ title, detail });
      return answer;
    },
  },
});

const nobodyToAsk = () => ({
  hasUI: false,
  ui: {
    confirm: async () => {
      throw new Error('there is nobody to ask');
    },
  },
});

const edit = (input: Record<string, unknown>) => ({ toolName: 'edit', input });

describe('a change to the app’s own shape', () => {
  it('asks the builder, naming the file', async () => {
    asked.length = 0;
    assert.equal(await handler()(edit({ path: 'tsconfig.json' }), answering(true)), undefined);
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.title ?? '', /tsconfig\.json/);
  });

  it('refuses it when the builder says no', async () => {
    assert.deepEqual(await handler()(edit({ path: 'tsconfig.json' }), answering(false)), {
      block: true,
      reason: 'The change to `tsconfig.json` was not allowed.',
    });
  });

  it('refuses it when the dialog is dismissed', async () => {
    const refused = await handler()(edit({ path: 'tsconfig.json' }), answering(undefined));
    assert.match(refused?.reason ?? '', /was not allowed/);
  });

  it('refuses it, without asking, where there is nobody to ask', async () => {
    const refused = await handler()(edit({ path: 'tsconfig.json' }), nobodyToAsk());
    assert.match(refused?.reason ?? '', /nobody to ask/);
  });

  it('asks once for a call naming several files, and only about the app’s shape', async () => {
    asked.length = 0;
    await handler()(edit({ paths: ['tsconfig.json', 'src/domain/project.ts'] }), answering(true));
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.title ?? '', /tsconfig\.json/);
    assert.doesNotMatch(asked[0]?.title ?? '', /project\.ts/);
  });

  it('asks about a hashline target', async () => {
    asked.length = 0;
    await handler()(edit({ path: '[tsconfig.json#1A2B]' }), answering(false));
    assert.equal(asked.length, 1);
    assert.match(asked[0]?.title ?? '', /tsconfig\.json/);
  });

  it('says nothing about a file that is not the app’s shape', async () => {
    asked.length = 0;
    assert.equal(await handler()(edit({ path: 'src/domain/project.ts' }), answering(true)), undefined);
    assert.equal(asked.length, 0);
  });

  it('leaves warp.yaml to its reviewer', async () => {
    asked.length = 0;
    assert.equal(await handler()(edit({ path: 'warp.yaml' }), answering(true)), undefined);
    assert.equal(asked.length, 0);
  });

  it('says nothing about another tool', async () => {
    asked.length = 0;
    assert.equal(
      await handler()({ toolName: 'read', input: { path: 'tsconfig.json' } }, answering(true)),
      undefined,
    );
    assert.equal(asked.length, 0);
  });
});
