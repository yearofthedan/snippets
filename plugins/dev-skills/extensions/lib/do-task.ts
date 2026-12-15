import { accessSync, constants } from 'node:fs';
import { join } from 'node:path';

export const executable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/* shortcut: reads the `./do` wrapper and `scripts/<task>` layout; read another layout when a repo with a different task runner adopts these hooks. */
export const hasDoTask = (root: string, task: string): boolean =>
  executable(join(root, 'do')) && executable(join(root, 'scripts', task));
