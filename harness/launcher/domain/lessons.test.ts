import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { markWithWorker } from './lessons.ts';

const change = { repo: 'warp', change: 'hopeful-otter' };

describe('markWithWorker', () => {
  it('marks each incident with the worker it came from', () => {
    assert.deepEqual(markWithWorker('## 2026-12-18 · warp · s1\n- **What went wrong:** one\n\n## 2026-12-19 · warp · s2\n', change), {
      incidents: '## 2026-12-18 · warp · s1\n- **Worker:** warp/hopeful-otter\n- **What went wrong:** one\n\n'
        + '## 2026-12-19 · warp · s2\n- **Worker:** warp/hopeful-otter\n',
      count: 2,
    });
  });

  it('gives no incidents for a blank inbox', () => {
    assert.deepEqual(markWithWorker('\n\n', change), { incidents: '', count: 0 });
  });
});
