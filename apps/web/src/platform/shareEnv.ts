import type { ShareEnv } from '../data/backup';

/** Multiple of 3 bytes, so the Base64 pieces join without padding in between. */
const PIECE = 3 * 256 * 1024;

export interface NativeFiles {
  /** Writes (first piece) or appends Base64 to a file in the app's cache. */
  write(name: string, base64: string, append: boolean): Promise<void>;
  /** `file://` address of a file written with `write`. */
  uri(name: string): Promise<string>;
  /** System dialog "save as"; false if the person closed it. */
  save(uri: string, name: string, mime: string): Promise<boolean>;
  remove(name: string): Promise<void>;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

/**
 * Files leave the packaged app through the system's "save as" dialog, which also offers cloud
 * drives. A WebView has neither `navigator.share` nor downloads of `blob:` addresses.
 */
export function appShareEnv(files: NativeFiles): ShareEnv {
  return {
    prefersShare: true,
    canShare: () => true,
    share: async (data) => {
      const file = data.files?.[0];
      if (!file) throw new TypeError('no file to hand over');
      try {
        for (let at = 0; at === 0 || at < file.size; at += PIECE) {
          const bytes = new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer());
          await files.write(file.name, toBase64(bytes), at > 0);
        }
        const saved = await files.save(await files.uri(file.name), file.name, file.type);
        if (!saved) throw new DOMException('closed by the person', 'AbortError');
      } finally {
        await files.remove(file.name);
      }
    },
    // There is no second way out; the caller reports the failure.
    download: () => {
      throw new Error('saving the file failed');
    },
  };
}
