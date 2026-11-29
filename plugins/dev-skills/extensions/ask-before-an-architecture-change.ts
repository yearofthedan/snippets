type ToolCall = { toolName: string; input: Record<string, unknown> };
type Context = {
  hasUI: boolean;
  ui: { confirm(title: string, detail?: string): Promise<boolean | undefined> };
};
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(
    event: 'tool_call',
    handler: (event: ToolCall, context: Context) => ToolCallResult | Promise<ToolCallResult>,
  ): void;
};

const THE_APPS_SHAPE: Record<string, true> = { 'warp.yaml': true, 'tsconfig.json': true };

const DETAIL =
  '`warp.yaml` declares the app’s modules, and what may import what; `tsconfig.json` is the program they are read from. Change them when the app’s shape changes, not to quiet a check.';

const appFiles = (input: Record<string, unknown>): string[] => {
  const { path, paths } = input;
  const named = Array.isArray(paths) && paths.every((it) => typeof it === 'string') ? paths : [path];
  return named
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.replace(/^\[(.+?)(?:#[0-9A-Fa-f]{4})?\]$/, '$1'))
    .filter((name) => Object.hasOwn(THE_APPS_SHAPE, name.split('/').pop() ?? ''));
};

export default function askBeforeAnArchitectureChange(pi: Extension): void {
  pi.on('tool_call', async (event, context) => {
    if (event.toolName !== 'edit' && event.toolName !== 'write') return undefined;
    const files = appFiles(event.input);
    if (files.length === 0) return undefined;
    const names = files.map((name) => `\`${name}\``).join(', ');
    if (!context.hasUI)
      return {
        block: true,
        reason: `${names} is the app’s own shape, and this session has nobody to ask about changing it: bring the change to the builder. ${DETAIL}`,
      };
    const allowed = await context.ui.confirm(`Change ${names}?`, DETAIL);
    return allowed === true
      ? undefined
      : { block: true, reason: `The change to ${names} was not allowed.` };
  });
}
