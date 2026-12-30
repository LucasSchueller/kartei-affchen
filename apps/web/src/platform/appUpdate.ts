import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { logger } from '../errors/logger';

/** Versions the native part knows about (ADR 0043). */
export interface AppUpdateState {
  /** Downloaded, runs from the next start on. */
  waiting: string | null;
  /** Offered by the server, but only for a newer APK than the installed one. */
  needsApp: string | null;
}

/** Own native plugin (`KarteiUpdatesPlugin.java`): new versions of the web app from our server. */
export interface KarteiUpdatesPlugin {
  state(): Promise<AppUpdateState>;
  ready(o: { version: string }): Promise<void>;
  failed(o: { version: string }): Promise<void>;
  apply(): Promise<void>;
  check(): Promise<void>;
  addListener(
    event: 'changed',
    listener: (state: AppUpdateState) => void,
  ): Promise<PluginListenerHandle>;
}

const NAME = 'KarteiUpdates';
const KarteiUpdates = registerPlugin<KarteiUpdatesPlugin>(NAME);

/** iOS and Android apps from before this plugin: a new version comes as a new app. */
const available = (): boolean => Capacitor.isPluginAvailable(NAME);

const quietly = (what: string, done: Promise<unknown>): void => {
  done.catch((e: unknown) => logger.warn(`${what} failed`, { err: e }));
};

export function watchAppUpdate(onState: (state: AppUpdateState) => void): void {
  if (!available()) return;
  const ask = (): void => quietly('asking for a new version', KarteiUpdates.state().then(onState));
  quietly('listening for new versions', KarteiUpdates.addListener('changed', onState));
  ask();
  // A download may have finished while the app was in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ask();
  });
}

/** Tells the native part that this version works; without it the app returns to the last one. */
export function reportAppReady(): void {
  if (available())
    quietly('confirming the version', KarteiUpdates.ready({ version: __APP_VERSION__ }));
}

/** This version does not work: the native part returns to the last good one, if there is one. */
export function reportAppFailed(): void {
  if (available())
    quietly('giving up the version', KarteiUpdates.failed({ version: __APP_VERSION__ }));
}

export function checkForAppUpdate(): void {
  if (available()) quietly('looking for a new version', KarteiUpdates.check());
}

/** Switches to the downloaded version, which loads the page again; else only loads it again. */
export async function applyAppUpdate(): Promise<void> {
  try {
    if (available() && (await KarteiUpdates.state()).waiting !== null) {
      await KarteiUpdates.apply();
      return;
    }
  } catch (e) {
    logger.warn('switching to the new version failed', { err: e });
  }
  window.location.reload();
}
