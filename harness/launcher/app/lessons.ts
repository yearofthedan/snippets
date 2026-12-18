import { markWithWorker } from '../domain/lessons.ts';
import { load } from './load.ts';
import { type Setup, step } from './setup.ts';

const printWorkerInbox = 'cat "$HOME/.omp/agent/lessons/inbox.md" 2>/dev/null || true';

const readInbox = (setup: Setup, id: string, container: string): string | undefined => {
  const { runtime } = setup;
  try {
    const state = runtime.state(container);
    if (state === undefined) return undefined;
    if (state !== 'running') {
      step(setup, `starting the stopped worker ${id} to read its lessons`);
      runtime.start(container);
    }
    return runtime.exec(container, ['sh', '-c', printWorkerInbox]).toString('utf8');
  } catch {
    return undefined;
  }
};

export const addLessonsToHost = (setup: Setup, given: string) => {
  const { changeId, container } = load(setup, given);
  const id = `${changeId.repo}/${changeId.change}`;
  const inbox = readInbox(setup, id, container);
  if (inbox === undefined) {
    setup.say(`${id}'s lessons are lost: its worker can't be read`);
    return;
  }
  const { incidents, count } = markWithWorker(inbox, changeId);
  if (incidents === '') return;
  let host: string;
  try {
    host = setup.lessons.add(incidents);
  } catch (error) {
    throw new Error(`${id} is kept because its lessons could not be added to the host's lessons inbox `
      + `(${error instanceof Error ? error.message : String(error)})`);
  }
  setup.say(`added ${id}'s ${count === 1 ? 'lesson incident' : `${count} lesson incidents`} to ${host}`);
};
