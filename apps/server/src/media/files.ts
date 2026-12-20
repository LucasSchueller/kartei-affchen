import { unlink } from 'node:fs/promises';

/** Deletes a file; true if it was there. Never throws (cleanup paths). */
export const unlinkQuiet = (file: string): Promise<boolean> =>
  unlink(file).then(
    () => true,
    () => false,
  );
