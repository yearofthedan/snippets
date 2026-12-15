type Handler = (
  event: { toolName: string; input: Record<string, unknown> },
  context: { cwd: string },
) => unknown;

const toolCallHandler = <Extension>(register: (pi: Extension) => void): Handler => {
  let registered: Handler | undefined;
  const pi = {
    on: (_event: string, next: Handler) => {
      registered = next;
    },
  };
  register(pi as unknown as Extension);
  if (registered === undefined) throw new Error('the extension registered no handler');
  return registered;
};

export const bashCalls = <Extension>(register: (pi: Extension) => void) => {
  const handler = (): Handler => toolCallHandler(register);
  const refused = (command: string, sessionCwd: string, namedCwd?: string): boolean =>
    handler()(
      { toolName: 'bash', input: namedCwd === undefined ? { command } : { command, cwd: namedCwd } },
      { cwd: sessionCwd },
    ) !== undefined;
  const reasonFor = (command: string, cwd: string): string =>
    (handler()({ toolName: 'bash', input: { command } }, { cwd }) as { reason?: string } | undefined)?.reason ?? '';
  return { handler, refused, reasonFor };
};
