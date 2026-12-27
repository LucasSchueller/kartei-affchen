import { logger } from '../errors/logger';

/** `kartei-affchen-sicherung-JJJJ-MM-TT.lernpaket` with the local calendar date (ADR 0016 section 6). */
export function backupFileName(at: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const day = `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `kartei-affchen-sicherung-${day}.lernpaket`;
}

/** `kartei-affchen-<stapel|alles>-JJJJ-MM-TT.lernpaket` for a shared package (plan M4 F12). */
export function exportFileName(scope: 'stapel' | 'alles', at: Date = new Date()): string {
  return backupFileName(at).replace('-sicherung-', `-${scope}-`);
}

/**
 * `shared` / `downloaded`: the file left the app. `cancelled`: the share sheet was closed.
 * `needsGesture`: the browser wants a fresh tap before it opens the share sheet (the export took
 * too long); the caller shows a button that calls `shareOrDownload` again.
 */
export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled' | 'needsGesture';

/** Browser features used by `shareOrDownload`; injectable for tests. */
export interface ShareEnv {
  /** Touch devices (iPad) get the share sheet with "Save to Files"; others a download. */
  prefersShare: boolean;
  canShare?: (data: ShareData) => boolean;
  share?: (data: ShareData) => Promise<void>;
  download: (blob: Blob, name: string) => void;
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  // Safari reads the URL after the click returns; revoking at once can break the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The real browser environment. */
export function browserShareEnv(): ShareEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const coarse =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches === true;
  return {
    prefersShare: coarse,
    ...(nav && typeof nav.canShare === 'function' ? { canShare: (d) => nav.canShare(d) } : {}),
    ...(nav && typeof nav.share === 'function' ? { share: (d) => nav.share(d) } : {}),
    download: downloadBlob,
  };
}

/**
 * Hands a finished file to the user (ADR 0016 section 6): on touch devices through the share sheet
 * (`navigator.share({ files })`, target "Save to Files" / iCloud Drive), otherwise as a download.
 */
export async function shareOrDownload(
  blob: Blob,
  name: string,
  given?: ShareEnv,
): Promise<ShareOutcome> {
  const env =
    given ??
    (__APP_SHELL__ ? (await import('../platform/native')).nativeShareEnv : browserShareEnv());
  if (env.prefersShare && env.share && env.canShare) {
    const file = new File([blob], name, { type: blob.type });
    const data: ShareData = { files: [file] };
    if (env.canShare(data)) {
      try {
        await env.share(data);
        return 'shared';
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
        if (e instanceof DOMException && e.name === 'NotAllowedError') return 'needsGesture';
        // Anything else (no share target, broken share sheet): the file must still leave the app.
        logger.warn('sharing failed, downloading instead', { err: e });
      }
    }
  }
  env.download(blob, name);
  return 'downloaded';
}
