import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface ReceivedFile {
  /** Copy inside the app's cache; delete it with `discard` after reading. */
  path: string;
  name: string;
}

/** Own native plugin (`KarteiFilesPlugin.java`): files from and to other apps. */
export interface KarteiFilesPlugin {
  /** Opens the system's "save as" dialog and copies the file `path` (inside the cache) there. */
  save(o: { path: string; name: string; mime: string }): Promise<{ saved: boolean }>;
  discard(o: { path: string }): Promise<void>;
  addListener(
    event: 'fileReceived',
    listener: (file: ReceivedFile) => void,
  ): Promise<PluginListenerHandle>;
  addListener(event: 'fileFailed', listener: () => void): Promise<PluginListenerHandle>;
}

export const KarteiFiles = registerPlugin<KarteiFilesPlugin>('KarteiFiles');
