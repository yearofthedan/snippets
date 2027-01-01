import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const condition = (name: string): RegExp => {
  const rule = readFileSync(join(import.meta.dirname, '..', 'rules', `${name}.md`), 'utf8');
  return new RegExp(/^condition: '\(\?m\)(.*)'$/m.exec(rule)?.[1] ?? '(?!)', 'm');
};

const allowed = [
  '// simplified: one repo; upgrade when there are two',
  '# workaround: tmux 3.5a exits 1 on a create; remove when it stops failing',
  '/* workaround: https://example.com/1; remove when closed */',
  '/* simplified: one repo, the only one there is;\n   upgrade when there are two. */',
];

describe('comments-tripwire', () => {
  const fires = (text: string): boolean => condition('comments-tripwire').test(text);

  it('fires on a comment without an allowed prefix', () => {
    for (const line of ['// explains the code', '/* explains the code */', 'set -eu # explains the line', '# a note on a setting', '// shortcut: one repo, widen at two'])
      assert.equal(fires(line), true, line);
  });

  it('allows the prefixes the comments rule names', () => {
    for (const line of [
      ...allowed,
      '# help: run the tests',
      '# shellcheck disable=SC2086',
      '# yaml-language-server: $schema=s.json',
      '# renovate: datasource=npm',
      '# syntax=docker/dockerfile:1',
    ])
      assert.equal(fires(line), false, line);
  });
});

describe('comments-ending', () => {
  const fires = (text: string): boolean => condition('comments-ending').test(text);

  it('fires on a comment that does not say when it goes', () => {
    for (const text of [
      '// simplified: one repo',
      '# workaround: tmux 3.5a exits 1 on a create; upgrade when it stops failing',
      '/* simplified: one repo */\nconst a = 1; // b; upgrade when c',
      '/* workaround: tmux 3.5a exits 1 on a create */',
      '// simplified: one repo\n// upgrade when there are two',
    ])
      assert.equal(fires(text), true, text);
  });

  it('allows a comment with its ending', () => {
    for (const text of allowed) assert.equal(fires(text), false, text);
  });
});
