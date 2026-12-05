import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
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

const edited = (folder: string) =>
  handler()({ toolName: 'edit', isError: false, input: { path: join(folder, 'a.ts') } }, { cwd: folder });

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
    assert.equal(handler()({ toolName: 'read', isError: false, input: { path: join(folder, 'a.ts') } }, { cwd: folder }), undefined);
  });

  it('says nothing about an edit that failed', () => {
    const folder = project();
    assert.equal(handler()({ toolName: 'edit', isError: true, input: { path: join(folder, 'a.ts') } }, { cwd: folder }), undefined);
  });

  it('reports what warp could not run over', () => {
    assert.deepEqual(edited(project({ status: 2, complaint: 'warp config: warp.yaml:2: no ruleset' })), {
      additionalContext: 'warp config: warp.yaml:2: no ruleset',
    });
  });

  it('says nothing where the project keeps no warp.yaml', () => {
    assert.equal(edited(project({ config: false })), undefined);
  });

  it('says warp could not run where the project keeps warp.yaml but no runnable ./do', () => {
    assert.deepEqual(edited(project({ wrapper: false })), {
      additionalContext: 'warp did not check this edit: warp.yaml is here, but there is no runnable ./do to run it with.',
    });
  });

  it('says warp could not run when it fails without saying why', () => {
    assert.deepEqual(edited(project({ status: 1 })), {
      additionalContext: 'warp did not check this edit: `./do warp diff` exited with status 1 and printed no reason.',
    });
  });

  it('says warp could not run when it prints something other than a report', () => {
    assert.deepEqual(edited(project({ report: 'command not found: warp' })), {
      additionalContext: 'warp did not check this edit: `./do warp diff` printed something other than a report: command not found: warp',
    });
  });

  it('checks the repository the edited file is in, not the one the session started in', () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'session-start-'));
    const folder = project();
    assert.deepEqual(
      handler()({ toolName: 'edit', isError: false, input: { path: join(folder, 'src', 'new', 'a.ts') } }, { cwd: elsewhere }),
      { additionalContext: 'warp diff HEAD --since-last-run --reporter omp' },
    );
  });

  it('reads a path given relative to the session', () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'session-start-'));
    const folder = project();
    assert.deepEqual(
      handler()({ toolName: 'write', isError: false, input: { path: relative(elsewhere, join(folder, 'a.ts')) } }, { cwd: elsewhere }),
      { additionalContext: 'warp diff HEAD --since-last-run --reporter omp' },
    );
  });

  it('says nothing outside a repository', () => {
    assert.equal(edited(mkdtempSync(join(tmpdir(), 'outside-a-repository-'))), undefined);
  });
});
