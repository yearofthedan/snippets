import { existsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export const pathsOf = (input: Record<string, unknown>): string[] => {
  const { path, paths } = input;
  if (Array.isArray(paths) && paths.every((it) => typeof it === 'string')) return paths;
  return typeof path === 'string' ? [path] : [];
};

export const unwrapped = (path: string): string => /^\[(.+?)(#[0-9A-Fa-f]{4})?\]$/.exec(path)?.[1] ?? path;

export const nearestDirectory = (path: string): string => {
  let at = existsSync(path) && statSync(path).isDirectory() ? path : dirname(path);
  while (!existsSync(at)) {
    const parent = dirname(at);
    if (parent === at) return at;
    at = parent;
  }
  return at;
};
