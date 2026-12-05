import { access, constants, mkdir } from 'node:fs/promises';

/** Creates `MEDIA_DIR` if needed and verifies it is writable. Throws with a path-free-of-secrets message. */
export async function ensureMediaDir(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
    await access(dir, constants.W_OK);
  } catch {
    throw new Error(`MEDIA_DIR "${dir}" cannot be created or is not writable`);
  }
}
