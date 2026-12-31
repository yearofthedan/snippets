import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const STRICTEST_FIRST = ['refused', 'builder decides', 'allowed'];
const SHOWN_CHARACTERS = 8000;

const realPath = (path) =>
  existsSync(path) || dirname(path) === path ? realpathSync(path) : join(realPath(dirname(path)), basename(path));
const isUnder = (folder, path) => path.startsWith(folder + sep);
const isDirectory = (path) => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
const isWarpYaml = (path) => basename(path) === 'warp.yaml';
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const textOf = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);
const namesIn = (folder) => (existsSync(folder) ? readdirSync(folder) : []);
const save = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const temp = realPath(tmpdir());
const state = join(temp, 'warp-gate');
const drafts = join(state, 'drafts');
const verdicts = join(state, 'verdicts');
const draftFile = (key) => join(drafts, `${key}.yaml`);
const draftHashFile = (key) => join(verdicts, 'drafts', key);
const draftedFor = (key) => join(verdicts, 'paths', key);
const verdictsOn = (key) => join(verdicts, 'reports', key);
const draftsReadBy = (agent) => join(verdicts, 'readers', agent);
const reportedFile = (agent) => join(verdicts, 'reported', agent);

const answer = (permissionDecision, permissionDecisionReason) => ({
  hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason },
});
const deny = (reason) => answer('deny', reason);
const tell = (hookEventName, additionalContext) => ({ hookSpecificOutput: { hookEventName, additionalContext } });

const sameFileInAnyWorktree = (path) => {
  let folder = dirname(path);
  while (!isDirectory(folder)) folder = dirname(folder);
  const git = spawnSync('git', ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'], {
    encoding: 'utf8',
  });
  if (git.status !== 0) return path;
  const [shared, top] = git.stdout.trim().split('\n');
  return join(shared, relative(top, path));
};

const isInATrialTree = (path) => {
  const real = realPath(path);
  if (!isUnder(temp, real)) return false;
  let folder = dirname(real);
  while (!isDirectory(folder)) folder = dirname(folder);
  const git = spawnSync('git', ['-C', folder, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  });
  if (git.status !== 0) return git.stderr?.includes('not a git repository') === true;
  const [own, shared] = git.stdout.trim().split('\n');
  return own !== shared;
};

const proposedContent = ({ content, old_string, new_string, replace_all }, current) => {
  if (content !== undefined) return { proposed: content };
  if (old_string === '' && !current) return { proposed: new_string };
  if (current?.includes('\r\n')) return { problem: 'the file has CRLF line endings. Use the Write tool' };
  const matches = old_string === '' ? 0 : (current ?? '').split(old_string).length - 1;
  if (matches === 0) return { problem: 'its old_string is not in the file exactly as written' };
  if (matches > 1 && !replace_all) return { problem: 'its old_string is in the file more than once' };
  const line = `${old_string}\n`;
  const isLineDeleted = new_string === '' && !old_string.endsWith('\n') && current.includes(line);
  return { proposed: current.split(isLineDeleted ? line : old_string).join(new_string) };
};

const strictestOn = (key) =>
  namesIn(verdictsOn(key))
    .map((agent) => JSON.parse(readFileSync(join(verdictsOn(key), agent), 'utf8')))
    .sort((a, b) => STRICTEST_FIRST.indexOf(a.verdict) - STRICTEST_FIRST.indexOf(b.verdict))[0];

const SHELL_TOKEN = /[;&|()`\n]|\d?>[>|]?|<|(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s;&|()`<>'"\\])+|\S/g;

const commandsIn = (shell) => {
  const commands = [{ words: [], written: [] }];
  let redirect = '';
  let isComment = false;
  for (const [token] of shell.replaceAll('\\\n', ' ').matchAll(SHELL_TOKEN)) {
    if (token === '\n') isComment = false;
    else if (isComment || token.startsWith('#')) {
      isComment = true;
      continue;
    }
    const word = token.replace(/['"\\]/g, '');
    const isRedirect = /^(\d?>[>|]?|<)$/.test(token);
    if (/^[;&|()`\n]$/.test(token)) commands.push({ words: [], written: [] });
    else if (!isRedirect && redirect === '') commands.at(-1).words.push(word);
    else if (!isRedirect && redirect !== '<') commands.at(-1).written.push(word);
    redirect = isRedirect ? token : '';
  }
  return commands;
};

const landsAt = (operands, cwd) => {
  const to = operands.at(-1) ?? '';
  const name = operands.slice(0, -1).find(isWarpYaml);
  return name && (to.endsWith('/') || isDirectory(resolve(cwd, to))) ? [`${to.replace(/\/$/, '')}/warp.yaml`] : [to];
};

const WRITTEN_BY = [
  [/^(tee|patch) /, (operands) => operands],
  [/^sed .*?(?<= )(-[a-zA-Z]*i|--in-place)/, (operands) => operands],
  [/^perl .*?(?<= )-[a-zA-Z0]*i/, (operands) => operands],
  [/^mv /, (operands, cwd) => [...operands.slice(0, -1), ...landsAt(operands, cwd)]],
  [/^(cp|ln|rsync) /, landsAt],
  [/^dd /, (operands) => operands.filter((word) => word.startsWith('of=')).map((word) => word.slice(3))],
  [/^git ((-[Cc] \S+|--\S+) )*(checkout|restore) /, (operands) => operands],
];

const warpYamlsWrittenBy = (shell, cwd) =>
  commandsIn(shell)
    .flatMap(({ words, written }) => {
      const start = words.findIndex((word) => !/^(\w+=.*|[!{]|if|then|else|do|sudo|env|command|xargs)$/.test(word));
      const command = words.slice(start);
      const operands = command.slice(1).filter((word) => !word.startsWith('-'));
      const targets = WRITTEN_BY.find(([pattern]) => pattern.test(`${basename(command[0] ?? '')} ${command.slice(1).join(' ')}`));
      return [...written, ...(targets?.[1](operands, cwd) ?? [])];
    })
    .filter(isWarpYaml);

const isLiteral = (path) => resolve(path) === path && !/[$~*?[{]/.test(path);

const namesTheVerdicts = (shell) =>
  /warp-gate\/\S*verdicts/.test(shell) ||
  [tmpdir(), temp].some((folder) =>
    shell.split(join(folder, 'warp-gate')).slice(1).some((rest) => !/^([\w.-]|\/+drafts\b)/.test(rest)),
  );

const refusalsBefore = (key) => {
  const file = textOf(draftedFor(key));
  const refusals = namesIn(join(verdicts, 'paths'))
    .filter((other) => other !== key && textOf(draftedFor(other)) === file)
    .map(strictestOn)
    .filter((judged) => judged?.verdict === 'refused')
    .map((judged) => judged.report);
  const share = Math.floor(SHOWN_CHARACTERS / refusals.length);
  const reports = refusals.map((report) => (report.length > share ? `${report.slice(0, share)} […]` : report));
  return reports.length === 0
    ? undefined
    : tell(
        'PostToolUse',
        `Earlier changes to this warp.yaml were refused. Where this draft makes one of them again, reworded or not, judge whether it answers that refusal. Their reports:\n\n${reports.join('\n\n---\n\n')}`,
      );
};

const noteTheDraftRead = ({ file_path }, agent) => {
  const path = realPath(file_path);
  const key = basename(path, '.yaml');
  if (path !== draftFile(key) || hash(textOf(path) ?? null) !== textOf(draftHashFile(key))) return undefined;
  save(join(draftsReadBy(agent), key), '');
  return refusalsBefore(key);
};

const recordTheReport = (report, agent, isHandedBack) => {
  const verdict = report
    .replace(/[*_`#>]/g, '')
    .trim()
    .match(/^(refused|builder decides|allowed)\b/i)?.[1]
    .toLowerCase();
  if ((!verdict && !isHandedBack) || existsSync(reportedFile(agent))) return;
  save(reportedFile(agent), '');
  const [key, ...others] = namesIn(draftsReadBy(agent));
  if (verdict && key && others.length === 0) save(join(verdictsOn(key), agent), JSON.stringify({ verdict, report }));
};

export const gateFor = ({ reviewer, startedWith, editedWith }) => {
  const gateAnEdit = (input, isReviewer) => {
    const path = realPath(input.file_path);
    if (path === verdicts || isUnder(verdicts, path)) return deny(`${verdicts} holds the verdicts of ${reviewer}, which only the plugin’s hooks may read or write.`);
    if (!isWarpYaml(path) && !isWarpYaml(input.file_path)) return undefined;
    if (isReviewer && isInATrialTree(path)) return undefined;

    if (input.content === undefined && input.old_string === undefined)
      return deny(
        `This edit of ${path} can’t be reviewed, because the file it would leave isn’t known until it runs. Write the whole file with ${editedWith}, which has it reviewed first.`,
      );

    const current = textOf(path);
    const { proposed, problem } = proposedContent(input, current);
    if (problem) return deny(`This edit of ${path} can’t be reviewed, because ${problem}.`);
    if (proposed === current) return deny(`This edit of ${path} changes nothing.`);

    const key = hash([path, current ?? null, proposed]);
    const judged = strictestOn(key);
    if (judged?.verdict === 'refused')
      return deny(
        `${reviewer} refused this change to ${path}, and another review of the same change won’t alter that. Its report:\n\n${judged.report}`,
      );
    if (judged?.verdict === 'allowed')
      return {
        ...tell('PreToolUse', `${reviewer} allowed this change to ${path}. Tell the user it did, with its report; if you can’t speak to them, pass both to whoever started you:\n\n${judged.report}`),
        report: judged.report,
      };
    if (judged) return answer('ask', `${reviewer} leaves this change to ${path} for the builder to decide. Its report:\n\n${judged.report}`);

    save(draftFile(key), proposed);
    save(draftHashFile(key), hash(proposed));
    save(draftedFor(key), sameFileInAnyWorktree(path));
    return deny(
      `This change to ${path} needs a review before it can be made. The file as it would be is saved at ${draftFile(key)}. ` +
        `Start a new ${reviewer} agent, ${startedWith}, and give it the repository’s directory, ${path}, that draft and your reason for the change. ` +
        'Then make this same change again. If you can’t start an agent, return this message to whoever started you.',
    );
  };

  const gateAShellCommand = ({ command }, isReviewer, cwd) => {
    if (namesTheVerdicts(command))
      return deny(`${verdicts} holds the verdicts of ${reviewer}, which only the plugin’s hooks may read or write. The drafts are in ${drafts}.`);
    const written = warpYamlsWrittenBy(command, cwd);
    if (written.length === 0) return undefined;
    if (!isReviewer)
      return deny(`This command writes a warp.yaml. Make the change with ${editedWith}, which has it reviewed first.`);
    return written.every((path) => isLiteral(path) && isInATrialTree(path))
      ? undefined
      : deny(
          `This command doesn’t give its warp.yaml as a full path, spelled out, in a git worktree under ${temp}. Apply the draft with cp to a path that is.`,
        );
  };

  const decide = ({ hook_event_name, tool_name, tool_input, agent_id, agent_type, last_assistant_message, cwd }) => {
    const isReviewer = agent_type === reviewer && Boolean(agent_id);
    if (hook_event_name === 'SubagentStop')
      return isReviewer ? recordTheReport(last_assistant_message ?? '', agent_id, false) : undefined;
    if (hook_event_name === 'PostToolUse')
      return isReviewer && tool_name === 'Read' ? noteTheDraftRead(tool_input, agent_id) : undefined;
    switch (tool_name) {
      case 'Write':
      case 'Edit':
        return gateAnEdit(tool_input, isReviewer);
      case 'Bash':
        return gateAShellCommand(tool_input, isReviewer, cwd);
      case 'SubagentHandback':
        return isReviewer ? recordTheReport(tool_input.message ?? '', agent_id, true) : undefined;
      case 'Agent':
        return tool_input.subagent_type === reviewer && tool_input.model
          ? deny(`${reviewer} runs on the model its own definition names. Start it without a model.`)
          : undefined;
    }
  };

  return decide;
};
