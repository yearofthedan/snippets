import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const here = join(import.meta.dirname, 'lib');
const core = join(import.meta.dirname, '..', '..', 'dev-skills', 'extensions', 'lib');

describe('lib', () => {
  for (const file of readdirSync(here))
    it(`${file} matches dev-skills, which owns it`, () => {
      assert.equal(readFileSync(join(here, file), 'utf8'), readFileSync(join(core, file), 'utf8'));
    });
});
