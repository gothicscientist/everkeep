/** What the program did, for when it runs without a window. */
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

const MAX_BYTES = 1024 * 1024;

/** Appends to `path`, and keeps one older file, so that it never grows without end. */
export function fileLog(path: string, maxBytes = MAX_BYTES): (line: string) => void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  return (line) => {
    try {
      if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) >= maxBytes) {
        renameSync(path, `${path}.1`);
      }
    } catch {
      // Something holds the file: carry on in the same one.
    }
    try {
      appendFileSync(path, `${line}\n`, { mode: 0o600 });
    } catch {
      // Saving clips matters more than writing about it.
    }
  };
}
