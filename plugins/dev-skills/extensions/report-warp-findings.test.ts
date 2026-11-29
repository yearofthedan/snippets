import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import reportWarpFindings, { type Extension } from './report-warp-findings.ts';

type Handler = Parameters<Extension['on']>[1];

const handler = (): Handler => {
  let registered: Handler | undefined;
  const pi: Extension = {
    on: (_event, next) => {
      registered = next;
    },
  };
  reportWarpFindings(pi);
  if (registered === undefined) throw new Error('the extension registered no handler');
  return registered;
};

const project = ({
  report = '{"additionalContext":"%s"}',
  complaint = '',
  status = 0,
  config = true,
  wrapper = true,
}: { report?: string; complaint?: string; status?: number; config?: boolean; wrapper?: boolean } = {}) => {
  const folder = mkdtempSync(join(tmpdir(), 'report-warp-findings-'));
  execFileSync('git', ['init', '-q', folder]);
  if (config) writeFileSync(join(folder, 'warp.yaml'), 'root:\n  modules: {}\n');
  if (wrapper) {
    writeFileSync(
      join(folder, 'do'),
      `#!/bin/sh\nprintf '${report}' "$*"\nprintf '%s' '${complaint}' >&2\nexit ${status}\n`,
    );
    chmodSync(join(folder, 'do'), 0o755);
  }
  return folder;
};

const edited = (folder: string) => handler()({ toolName: 'edit', isError: false }, { cwd: folder });

describe('reporting what an edit crossed', () => {
  it('reports the findings warp printed', () => {
    assert.deepEqual(edited(project()), {
      additionalContext: 'warp diff HEAD --since-last-run --reporter omp',
    });
  });

  it('says nothing when warp reports nothing', () => {
    assert.equal(edited(project({ report: '' })), undefined);
  });

  it('says nothing about a tool that writes no file', () => {
    const folder = project();
    assert.equal(handler()({ toolName: 'read', isError: false }, { cwd: folder }), undefined);
  });

  it('says nothing about an edit that failed', () => {
    const folder = project();
    assert.equal(handler()({ toolName: 'edit', isError: true }, { cwd: folder }), undefined);
  });

  it('reports what warp could not run over', () => {
    assert.deepEqual(edited(project({ status: 2, complaint: 'warp config: warp.yaml:2: no ruleset' })), {
      additionalContext: 'warp config: warp.yaml:2: no ruleset',
    });
  });

  it('says nothing where the project keeps no warp.yaml', () => {
    assert.equal(edited(project({ config: false })), undefined);
  });

  it('says nothing where there is no warp task to run', () => {
    assert.equal(edited(project({ wrapper: false })), undefined);
  });

  it('says nothing outside a repository', () => {
    assert.equal(edited(mkdtempSync(join(tmpdir(), 'outside-a-repository-'))), undefined);
  });
});
