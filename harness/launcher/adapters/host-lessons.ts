import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { HostLessons } from '../ports/host-lessons.ts';
import type { Read } from '../ports/process.ts';

const separator = (before: string) => before === '' || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';

export const ompLessonsInbox = (read: Read): HostLessons => ({
  add(incidents) {
    const inbox = join(read('omp', ['config', 'path'], { quiet: true }), 'lessons', 'inbox.md');
    mkdirSync(dirname(inbox), { recursive: true });
    appendFileSync(inbox, `${separator(existsSync(inbox) ? readFileSync(inbox, 'utf8') : '')}${incidents}`);
    return inbox;
  },
});
