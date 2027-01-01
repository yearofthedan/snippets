import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const rule = readFileSync(join(import.meta.dirname, '..', 'rules', 'comments-tripwire.md'), 'utf8');
const pattern = /^condition: '\(\?m\)(.*)'$/m.exec(rule)?.[1] ?? '';
const fires = (line: string): boolean => new RegExp(pattern, 'm').test(line);

describe('comments-tripwire', () => {
  it('fires on a comment without an allowed prefix', () => {
    for (const line of ['// explains the code', '/* explains the code */', 'set -eu # explains the line', '# a note on a setting'])
      assert.equal(fires(line), true, line);
  });

  it('allows the prefixes the comments rule names', () => {
    for (const line of [
      '// shortcut: one repo, widen at two',
      '# workaround: tmux 3.5a exits 1 on a create; remove when it stops failing',
      '/* workaround: https://example.com/1; remove when closed */',
      '# help: run the tests',
      '# shellcheck disable=SC2086',
      '# yaml-language-server: $schema=s.json',
      '# renovate: datasource=npm',
      '# syntax=docker/dockerfile:1',
    ])
      assert.equal(fires(line), false, line);
  });
});
