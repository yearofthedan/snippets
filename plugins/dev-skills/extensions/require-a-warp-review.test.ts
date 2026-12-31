import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { repository } from './fixtures/repository.ts';

const script = join(import.meta.dirname, 'require-a-warp-review.mjs');
const REVIEWER = 'dev-skills:warp-reviewer';
const BEFORE = 'modules:\n  app: {}\n';
const AFTER = 'modules:\n  app: {}\n  domain: {}\n';

type Input = Record<string, unknown>;
type Agent = { agent_id?: string; agent_type?: string };
type Decision = { permissionDecision: string; permissionDecisionReason: string };

let temp: string;
let repo: string;
let warp: string;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'warp-review-')));
  repo = realpathSync(repository());
  warp = join(repo, 'warp.yaml');
  writeFileSync(warp, BEFORE);
});

const run = (event: Input): Decision | undefined => {
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    input: JSON.stringify({ cwd: repo, ...event }),
    env: { ...process.env, TMPDIR: temp },
  });
  assert.equal(result.stderr, '');
  assert.equal(result.status, 0);
  return result.stdout === '' ? undefined : JSON.parse(result.stdout).hookSpecificOutput;
};

const call = (tool_name: string, tool_input: Input, agent: Agent = {}) =>
  run({ hook_event_name: 'PreToolUse', tool_name, tool_input, ...agent });
const write = (content = AFTER, agent?: Agent, file_path = warp) => call('Write', { file_path, content }, agent);
const edit = (input: Input, agent?: Agent) => call('Edit', { file_path: warp, ...input }, agent);
const bash = (command: string, agent?: Agent) => call('Bash', { command }, agent);
const reviewer = (agent_id = 'a1'): Agent => ({ agent_id, agent_type: REVIEWER });

const draftIn = (decision: Decision | undefined): string => {
  const path = decision?.permissionDecisionReason.match(/\S+\/drafts\/\w+\.yaml/)?.[0];
  assert.ok(path, 'the denial names no draft');
  return path;
};
const read = (file_path: string, agent: Agent = reviewer()) =>
  run({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path }, ...agent });
const handBack = (message: string, agent: Agent = reviewer()) => call('SubagentHandback', { message }, agent);
const stop = (last_assistant_message: string, agent: Agent = reviewer()) =>
  run({ hook_event_name: 'SubagentStop', last_assistant_message, ...agent });
const review = (report: string, agent = reviewer(), draft = draftIn(write())) => {
  read(draft, agent);
  handBack(report, agent);
};

const isUnreviewed = (decision: Decision | undefined) => {
  assert.equal(decision?.permissionDecision, 'deny');
  assert.match(decision.permissionDecisionReason, /needs a review/);
};

describe('a warp.yaml change nobody has judged', () => {
  it('is denied, with the proposed file saved for the reviewer', () => {
    const decision = write();
    isUnreviewed(decision);
    assert.match(decision?.permissionDecisionReason ?? '', /dev-skills:warp-reviewer/);
    assert.ok(decision?.permissionDecisionReason.includes(warp));
    assert.equal(readFileSync(draftIn(decision), 'utf8'), 'modules:\n  app: {}\n  domain: {}\n');
  });

  it('is denied where there is no warp.yaml yet', () => {
    const decision = write(AFTER, {}, join(repo, 'packages/new/warp.yaml'));
    isUnreviewed(decision);
    assert.equal(readFileSync(draftIn(decision), 'utf8'), 'modules:\n  app: {}\n  domain: {}\n');
  });

  it('is denied in a nested folder and outside the session’s directory', () => {
    mkdirSync(join(repo, 'packages/a'), { recursive: true });
    isUnreviewed(write(AFTER, {}, join(repo, 'packages/a/warp.yaml')));
    isUnreviewed(write(AFTER, {}, join(repository(), 'warp.yaml')));
  });

  it('is denied to a subagent of another type', () => {
    isUnreviewed(write(AFTER, { agent_id: 'b1', agent_type: 'general-purpose' }));
  });

  it('is denied through a link to the file', () => {
    symlinkSync(warp, join(repo, 'link.yaml'));
    isUnreviewed(write(AFTER, {}, join(repo, 'link.yaml')));
  });

  it('is denied when it leaves the file as it is', () => {
    const decision = write(BEFORE);
    assert.equal(decision?.permissionDecision, 'deny');
    assert.match(decision.permissionDecisionReason, /changes nothing/);
  });
});

describe('an edit of warp.yaml', () => {
  const draftOf = (input: Input) => readFileSync(draftIn(edit(input)), 'utf8');

  it('is drafted as the file it would leave', () => {
    assert.equal(draftOf({ old_string: 'app', new_string: 'ui' }), 'modules:\n  ui: {}\n');
  });

  it('takes the new text literally', () => {
    assert.equal(draftOf({ old_string: 'app', new_string: "$&$'" }), "modules:\n  $&$': {}\n");
  });

  it('replaces every match when asked to', () => {
    writeFileSync(warp, 'a: 1\na: 2\n');
    assert.equal(draftOf({ old_string: 'a:', new_string: 'b:', replace_all: true }), 'b: 1\nb: 2\n');
  });

  it('removes the line break after text it deletes, as the Edit tool does', () => {
    assert.equal(draftOf({ old_string: '\n  app: {}', new_string: '' }), 'modules:');
    writeFileSync(warp, 'k: a b\nj: a\nl: a\n');
    assert.equal(draftOf({ old_string: 'a', new_string: '', replace_all: true }), 'k: a b\nj: l: ');
    assert.equal(draftOf({ old_string: 'k: a b\n', new_string: '' }), 'j: a\nl: a\n');
  });

  it('is denied, and sent to the Write tool, in a file with CRLF line endings', () => {
    writeFileSync(warp, 'a: 1\r\n');
    const decision = edit({ old_string: 'a', new_string: 'b' });
    assert.equal(decision?.permissionDecision, 'deny');
    assert.match(decision.permissionDecisionReason, /CRLF.*Write tool/);
  });

  it('creates the file from an empty old text', () => {
    const file_path = join(repo, 'new/warp.yaml');
    assert.equal(draftOf({ file_path, old_string: '', new_string: 'a: 1\n' }), 'a: 1\n');
  });

  for (const [title, input, reason] of [
    ['whose old text is not there exactly', { old_string: '“app”', new_string: 'ui' }, /not in/],
    ['whose old text is there twice', { old_string: 'p', new_string: 'q' }, /more than once/],
    ['of a file with text, from an empty old text', { old_string: '', new_string: 'ui' }, /not in/],
    ['that changes nothing', { old_string: 'app', new_string: 'app' }, /changes nothing/],
  ] as const) {
    it(`is denied without a draft ${title}`, () => {
      const decision = edit(input);
      assert.equal(decision?.permissionDecision, 'deny');
      assert.match(decision.permissionDecisionReason, reason);
      assert.doesNotMatch(decision.permissionDecisionReason, /drafts/);
    });
  }
});

const assertAllowed = (decision: Decision | undefined) => {
  assert.equal(decision?.permissionDecision, undefined);
  assert.match(decision?.additionalContext ?? '', /allowed/);
};

describe('a warp.yaml change the reviewer has judged', () => {
  for (const [report, permissionDecision] of [
    ['Refused\n\ndomain hides nothing.', 'deny'],
    ['Builder decides\n\nit raises a limit.', 'ask'],
    ['## **Refused**: domain hides nothing.', 'deny'],
    ['**Builder decides:** it raises a limit.', 'ask'],
  ]) {
    it(`answers ${permissionDecision} with the report “${report?.split('\n')[0]}”`, () => {
      review(report ?? '');
      const decision = write();
      assert.equal(decision?.permissionDecision, permissionDecision);
      assert.match(decision.permissionDecisionReason, /dev-skills:warp-reviewer/);
      assert.ok(decision.permissionDecisionReason.includes(report ?? ''));
    });
  }

  it('lets an allowed change through, handing the session the report to pass on', () => {
    const report = 'Allowed. A module for a new part.';
    review(report);
    const decision = write();
    assert.equal(decision?.permissionDecision, undefined);
    assert.match(decision?.additionalContext ?? '', /dev-skills:warp-reviewer allowed/);
    assert.match(decision?.additionalContext ?? '', /Tell the user/);
    assert.match(decision?.additionalContext ?? '', /whoever started you/);
    assert.ok(decision?.additionalContext?.includes(report));
  });

  it('lets through an edit that leaves the same file as the judged write', () => {
    review('Allowed');
    const same = { old_string: 'app: {}\n', new_string: 'app: {}\n  domain: {}\n' };
    assertAllowed(edit(same));
  });

  it('takes the verdict from the closing text where the agent hands nothing back', () => {
    read(draftIn(write()));
    stop('Allowed');
    assertAllowed(write());
  });

  it('needs a new review once the proposed file differs', () => {
    review('Allowed');
    isUnreviewed(write(`${AFTER}  ui: {}\n`));
  });

  it('needs a new review once the file it replaces differs', () => {
    review('Allowed');
    writeFileSync(warp, 'modules: {}\n');
    isUnreviewed(write());
  });

  it('needs a new review for the same change to another file', () => {
    review('Allowed');
    const other = join(repo, 'plan/warp.yaml');
    writeFileSync(other, BEFORE);
    isUnreviewed(write(AFTER, {}, other));
  });

  it('keeps the strictest verdict, whichever came first', () => {
    const draft = draftIn(write());
    review('Builder decides', reviewer('a1'), draft);
    review('Allowed', reviewer('a2'), draft);
    assert.match(write()?.permissionDecisionReason ?? '', /Builder decides/);
    review('Refused', reviewer('a3'), draft);
    review('Allowed', reviewer('a4'), draft);
    assert.equal(write()?.permissionDecision, 'deny');
  });

  it('keeps an agent’s first report', () => {
    review('Refused');
    handBack('Allowed');
    stop('Allowed');
    assert.equal(write()?.permissionDecision, 'deny');
  });

  it('ignores the closing text after a report with no verdict', () => {
    review('I could not decide.');
    stop('Allowed');
    isUnreviewed(write());
  });

  it('waits for the report of an agent that stopped to wait', () => {
    read(draftIn(write()));
    stop('Waiting for warp to finish.');
    stop('Allowed');
    assertAllowed(write());
  });
});

describe('a draft that follows a refusal', () => {
  const shownOnReading = (content: string, file = warp) => read(draftIn(write(content, {}, file)), reviewer('a9'));

  it('hands its reviewer every earlier refusal of that file', () => {
    review('Refused: the first shape.');
    review('Refused: the second shape.', reviewer('a2'), draftIn(write(`${AFTER}  ui: {}\n`)));
    const shown = shownOnReading(`${AFTER}  # reworded\n`)?.additionalContext ?? '';
    assert.match(shown, /the first shape/);
    assert.match(shown, /the second shape/);
    assert.match(shown, /answers/);
  });

  it('counts the same file in another worktree of the repository', () => {
    const git = (...args: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
    git('init');
    git('add', 'warp.yaml');
    git('commit', '-m', 'warp');
    const tree = `${repo}-tree`;
    git('worktree', 'add', tree);
    review('Refused: the first shape.');
    assert.match(shownOnReading(`${AFTER}  ui: {}\n`, join(tree, 'warp.yaml'))?.additionalContext ?? '', /the first shape/);
    rmSync(tree, { recursive: true, force: true });
  });

  it('keeps long reports within what a hook can hand over', () => {
    review(`Refused: the first shape. ${'x'.repeat(9000)}`);
    review(`Refused: the second shape. ${'x'.repeat(9000)}`, reviewer('a2'), draftIn(write(`${AFTER}  ui: {}\n`)));
    const shown = shownOnReading(`${AFTER}  # reworded\n`)?.additionalContext ?? '';
    assert.ok(shown.length < 10_000);
    assert.match(shown, /the first shape/);
    assert.match(shown, /the second shape/);
  });

  it('does not show a draft its own refusal', () => {
    const draft = draftIn(write());
    review('Refused', reviewer('a1'), draft);
    assert.equal(read(draft, reviewer('a2')), undefined);
  });

  it('says nothing about verdicts that were not refusals', () => {
    review('Allowed');
    assert.equal(shownOnReading(`${AFTER}  ui: {}\n`), undefined);
  });

  it('says nothing about a refusal of another file', () => {
    review('Refused: the first shape.');
    const other = join(repo, 'plan/warp.yaml');
    writeFileSync(other, BEFORE);
    assert.equal(shownOnReading(AFTER, other), undefined);
  });
});

describe('a report that is not a verdict on the draft', () => {
  for (const [title, agent] of [
    ['another type of agent', { agent_id: 'b1', agent_type: 'general-purpose' }],
    ['a session running as the reviewer', { agent_type: REVIEWER }],
  ] as const) {
    it(`is ignored from ${title}`, () => {
      read(draftIn(write()), agent);
      handBack('Allowed', agent);
      stop('Allowed', agent);
      isUnreviewed(write());
    });
  }

  it('is ignored from a reviewer that read no draft', () => {
    write();
    handBack('Allowed');
    isUnreviewed(write());
  });

  it('is ignored from a reviewer whose read of the draft was not carried out', () => {
    call('Read', { file_path: draftIn(write()) }, reviewer());
    handBack('Allowed');
    isUnreviewed(write());
  });

  it('is ignored from a reviewer that read two drafts', () => {
    read(draftIn(write()));
    read(draftIn(write('modules: {}\n')));
    handBack('Allowed');
    isUnreviewed(write());
    isUnreviewed(write('modules: {}\n'));
  });

  it('is ignored when the draft was altered before it was read, and the draft is put back', () => {
    const draft = draftIn(write());
    writeFileSync(draft, 'modules: {}\n');
    read(draft);
    handBack('Allowed');
    isUnreviewed(write());
    assert.equal(readFileSync(draft, 'utf8'), 'modules:\n  app: {}\n  domain: {}\n');
  });

  it('is ignored when it holds no verdict word, or holds one later', () => {
    review('The change is Allowed');
    isUnreviewed(write());
  });
});

describe('a shell command that writes a warp.yaml', () => {
  for (const command of [
    'echo "a: 1" > warp.yaml',
    'echo "a: 1" >>"packages/a/warp.yaml"',
    'echo a >| warp.yaml',
    "cat > warp.yaml <<'EOF'\na: 1\nEOF",
    'cat draft | tee -a warp.yaml',
    "sed -i 's|a|b|' warp.yaml",
    "sed -Ei.bak 's/a/b/' ./warp.yaml",
    "sed --in-place 's/a/b/' warp.yaml",
    "perl -pi -e 's/a/b/' warp.yaml",
    'cd packages && cp /tmp/draft.yaml warp.yaml',
    'cp /tmp/warp.yaml .',
    'cp /tmp/warp.yaml plan',
    'mv warp.yaml old.yaml',
    'mv /tmp/draft.yaml warp.yaml',
    'ln -sf /tmp/draft.yaml warp.yaml',
    'rsync /tmp/draft.yaml warp.yaml',
    'dd if=/tmp/draft.yaml of=warp.yaml',
    'patch warp.yaml < /tmp/change.patch',
    'git checkout main -- warp.yaml',
    'git -C packages restore warp.yaml',
    'if true; then cp /tmp/draft.yaml warp.yaml; fi',
    'x=$(cp /tmp/draft.yaml warp.yaml)',
    'cp /tmp/draft.yaml warp.yaml # apply it',
    'A=1 sudo cp /tmp/draft.yaml warp.yaml',
    'cp /tmp/draft.yaml warp.yaml 2>/dev/null',
    'cp /tmp/draft.yaml \\\n  warp.yaml',
  ]) {
    it(`is denied: ${command}`, () => {
      const decision = bash(command);
      assert.equal(decision?.permissionDecision, 'deny');
      assert.match(decision.permissionDecisionReason, /Edit or Write tool/);
    });
  }
});

describe('a shell command that leaves warp.yaml alone', () => {
  for (const command of [
    'cat warp.yaml',
    'grep -n "app >" warp.yaml > /tmp/found.txt',
    "sed -n '1,5p' warp.yaml",
    'cp warp.yaml /tmp/backup.yaml',
    'cp warp.yaml warp.yaml.bak',
    'warp check 2>&1 | tee /tmp/out.txt; cat warp.yaml',
    'git diff main -- warp.yaml',
    'tee /tmp/copy.yaml < warp.yaml',
    'git commit -m "cp a warp.yaml > warp.yaml" warp.yaml',
    'git checkout local/warp-gate',
    'echo hello > notes.txt',
  ]) {
    it(`passes: ${command}`, () => assert.equal(bash(command), undefined));
  }
});

describe('the reviewer’s own trial of a draft', () => {
  const trialTree = (): string => {
    const tree = join(temp, 'tree');
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', tree]);
    return join(tree, 'warp.yaml');
  };

  it('passes in a linked worktree under the temp folder', () => {
    const target = trialTree();
    assert.equal(bash(`cp ${draftIn(write())} ${target}`, reviewer()), undefined);
    assert.equal(bash(`cat draft > "${target}"`, reviewer()), undefined);
    assert.equal(write(AFTER, reviewer(), target), undefined);
  });

  it('passes in a temp folder outside any repository', () => {
    assert.equal(bash(`cp a.yaml ${join(temp, 'copy/warp.yaml')}`, reviewer()), undefined);
  });

  it('is denied to anyone else', () => {
    const target = trialTree();
    assert.equal(bash(`cp a.yaml ${target}`)?.permissionDecision, 'deny');
    assert.equal(bash(`cp a.yaml ${target}`, { agent_type: REVIEWER })?.permissionDecision, 'deny');
    isUnreviewed(write(AFTER, { agent_id: 'b1', agent_type: 'general-purpose' }, target));
  });

  it('is denied in a main worktree, even under the temp folder', () => {
    const main = join(temp, 'main');
    execFileSync('git', ['init', '-q', main]);
    assert.equal(bash(`cp a.yaml ${join(main, 'warp.yaml')}`, reviewer())?.permissionDecision, 'deny');
    isUnreviewed(write(AFTER, reviewer(), join(main, 'warp.yaml')));
  });

  it('is denied in a linked worktree outside the temp folder', () => {
    const tree = `${repo}-linked`;
    execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '--detach', tree]);
    assert.equal(bash(`cp a.yaml ${tree}/warp.yaml`, reviewer())?.permissionDecision, 'deny');
  });

  it('is denied through a link out of the temp folder', () => {
    symlinkSync(repo, join(temp, 'link'));
    assert.equal(bash(`cp a.yaml ${temp}/link/warp.yaml`, reviewer())?.permissionDecision, 'deny');
  });

  it('is denied where the path is not literal, and says to spell it out', () => {
    const target = trialTree();
    for (const command of [
      `cd ${dirname(target)} && cp a.yaml warp.yaml`,
      'cp a.yaml $tree/warp.yaml',
      `cp a.yaml ${temp}/*/warp.yaml`,
      `cp a.yaml ${temp}/tree/../tree/warp.yaml`,
      `cp a.yaml ${target}; cp a.yaml ${warp}`,
    ]) {
      const decision = bash(command, reviewer());
      assert.equal(decision?.permissionDecision, 'deny', command);
      assert.match(decision.permissionDecisionReason, /full path/);
    }
  });
});

describe('the recorded verdicts', () => {
  const verdicts = () => join(temp, 'warp-gate/verdicts');

  it('can’t be written by the file tools, by the reviewer or anyone else', () => {
    const file_path = join(verdicts(), 'x/a1.json');
    for (const agent of [{}, reviewer()]) {
      assert.equal(call('Write', { file_path, content: '{}' }, agent)?.permissionDecision, 'deny');
      const swap = { file_path, old_string: 'Refused', new_string: 'Allowed' };
      assert.equal(call('Edit', swap, agent)?.permissionDecision, 'deny');
    }
  });

  it('can’t be named by a shell command, nor the folder that holds them', () => {
    for (const command of [
      `ls ${verdicts()}`,
      'echo x > "$TMPDIR"/warp-gate/verdicts/x',
      `rm -rf ${temp}/warp-gate`,
      `cd ${temp}/warp-gate/drafts/../verdicts`,
    ])
      for (const agent of [{}, reviewer()])
        assert.equal(bash(command, agent)?.permissionDecision, 'deny', command);
  });

  it('leave the drafts beside them readable', () => {
    const draft = draftIn(write());
    assert.equal(bash(`diff ${warp} ${draft}`), undefined);
    assert.equal(bash(`ls ${temp}/warp-gate-notes`), undefined);
  });
});

describe('a dispatch of the reviewer', () => {
  const dispatch = (input: Input) => call('Agent', { prompt: 'Judge it', ...input });

  it('is denied when it picks the model', () => {
    const decision = dispatch({ subagent_type: REVIEWER, model: 'haiku' });
    assert.equal(decision?.permissionDecision, 'deny');
    assert.match(decision.permissionDecisionReason, /model/);
  });

  it('passes otherwise', () => {
    assert.equal(dispatch({ subagent_type: REVIEWER }), undefined);
    assert.equal(dispatch({ subagent_type: 'general-purpose', model: 'haiku' }), undefined);
  });
});

it('says nothing about any other file', () => {
  assert.equal(write('warp.yaml', {}, join(repo, 'notes.txt')), undefined);
  assert.equal(write('a: 1', {}, join(repo, 'my-warp.yaml')), undefined);
  assert.equal(read(warp), undefined);
});
