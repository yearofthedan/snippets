import type { ChangeId } from './change.ts';

const incidentHeading = /^## /;

export const markWithWorker = (inbox: string, { repo, change }: ChangeId): { incidents: string; count: number } => {
  const lines = inbox.trim() === '' ? [] : inbox.trimEnd().split('\n');
  const tag = `- **Worker:** ${repo}/${change}`;
  const tagged = lines.flatMap((line) => incidentHeading.test(line) ? [line, tag] : [line]);
  return { incidents: tagged.length > 0 ? `${tagged.join('\n')}\n` : '', count: lines.filter((line) => incidentHeading.test(line)).length };
};
