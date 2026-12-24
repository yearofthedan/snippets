type ToolCall = { toolName: string; input: Record<string, unknown> };
type ToolCallResult = { block: true; reason: string } | undefined;

export type Extension = {
  on(event: 'tool_call', handler: (event: ToolCall) => ToolCallResult): void;
};

const reason =
  "The next pnpm command run through a linked `node_modules` can reinstall it, which points the other checkout's packages into this one and breaks them once this one is deleted. Leave the link out and run `pnpm install` in this checkout.";

/* shortcut: reads the command as text, so that a link in a script it writes is found; one behind `sh -c`, `sudo` or
   `ln -t`, or made by a program, passes; read those once a session is seen to link that way. */
const LINKS = /(?:^|[\n;&|({]|\b(?:do|then|else)\s)[ \t]*ln(?:\s+-\S+)+\s+((?:"[^"]*"|'[^']*'|[^\s"';&|()])+)/g;

export default function refuseALinkedNodeModules(pi: Extension): void {
  pi.on('tool_call', (event) => {
    if (event.toolName !== 'bash' || typeof event.input.command !== 'string') return undefined;
    for (const [, source = ''] of event.input.command.matchAll(LINKS))
      if (/(?:^|\/)node_modules\/?$/.test(source.replace(/["']/g, ''))) return { block: true, reason };
    return undefined;
  });
}
