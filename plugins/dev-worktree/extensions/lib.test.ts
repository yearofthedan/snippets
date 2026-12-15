import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const copy = join(import.meta.dirname, 'lib');
const original = join(import.meta.dirname, '..', '..', 'dev-skills', 'extensions', 'lib');

describe('lib, a copy of dev-skills/extensions/lib, since an omp plugin loads only its own files', () => {
  for (const file of readdirSync(copy))
    it(`${file} matches the dev-skills original`, () => {
      assert.equal(readFileSync(join(copy, file), 'utf8'), readFileSync(join(original, file), 'utf8'));
    });
});
