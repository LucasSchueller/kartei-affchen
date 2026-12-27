import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { KarteiStore } from '@kartei/core';
import { logger } from '../errors/logger';
import { incomingFile } from './incomingFile';
import { KarteiFiles, type ReceivedFile } from './karteiFiles';
import type { ReminderDeps } from './reminder';
import { createAppFetch, installAppFetch } from './serverFetch';
import { createAppSession, openSecureVault, type TokenVault } from './session';
import { appShareEnv } from './shareEnv';
import { SERVER_URL } from './shell';

/*
 * Everything that touches a Capacitor plugin. Only loaded in the packaged app (`IS_APP`), always
 * by dynamic import, so the web app carries none of it.
 */

const noVault: TokenVault = { read: () => Promise.resolve(null), write: () => Promise.resolve() };

/** Loads the saved session and points all server calls to the server. Never fails: learning works anyway. */
export async function startApp(): Promise<void> {
  let vault = noVault;
  let token: string | null = null;
  try {
    vault = await openSecureVault();
    token = await vault.read();
  } catch (e) {
    logger.warn('reading the session failed', { err: e });
  }
  installAppFetch(createAppFetch(SERVER_URL, createAppSession(token, vault)));
}

async function takeFile({ path, name }: ReceivedFile): Promise<void> {
  try {
    const res = await fetch(Capacitor.convertFileSrc(path));
    if (!res.ok) throw new Error(`reading the received file failed (${res.status})`);
    incomingFile.offer(new File([await res.blob()], name));
  } finally {
    await KarteiFiles.discard({ path });
  }
}

/** Files from "Teilen" and "Öffnen mit", also the one that started the app. */
export function listenForFiles(onFailed: () => void): () => void {
  const failed = (e: unknown): void => {
    logger.warn('receiving a file failed', { err: e });
    onFailed();
  };
  const handles = [
    KarteiFiles.addListener('fileReceived', (file) => void takeFile(file).catch(failed)),
    KarteiFiles.addListener('fileFailed', () => failed(new Error('file not readable'))),
  ];
  return () => {
    for (const h of handles) void h.then((l) => l.remove());
  };
}

/** Android's back button: one page back, and from the first page out of the app. */
export function listenForBack(): () => void {
  const handle = App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });
  return () => void handle.then((l) => l.remove());
}

/** The system's browser on top of the app (Custom Tab, Safari view). */
export const openBrowser = (url: string): Promise<void> => Browser.open({ url });

/** Addresses that open the app, also the one that started it. */
export function listenForUrls(onUrl: (url: string) => void): () => void {
  const received = (url: string): void => {
    onUrl(url);
    // Android's browser tab closes by itself; on iOS the view stays in front of the app.
    if (Capacitor.getPlatform() === 'ios') {
      Browser.close().catch((e: unknown) => logger.warn('closing the browser failed', { err: e }));
    }
  };
  const handle = App.addListener('appUrlOpen', ({ url }) => received(url));
  void App.getLaunchUrl().then((launch) => {
    if (launch?.url) received(launch.url);
  });
  return () => void handle.then((l) => l.remove());
}

const CHANNEL = 'erinnerung';
/** Notification ids 1 to 14 belong to the reminder. */
const FIRST_ID = 1;

export function reminderDeps(
  store: KarteiStore,
  text: { title: string; body: string; channel: string },
): ReminderDeps {
  return {
    now: () => new Date(),
    permission: async (ask) => {
      const state = ask
        ? await LocalNotifications.requestPermissions()
        : await LocalNotifications.checkPermissions();
      return state.display === 'granted';
    },
    studiedToday: async (now) => {
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return (await store.reviews.firstAtAfter(midnight.toISOString())) !== null;
    },
    plan: async (at) => {
      const { notifications } = await LocalNotifications.getPending();
      if (notifications.length > 0) await LocalNotifications.cancel({ notifications });
      if (at.length === 0) return;
      if (Capacitor.getPlatform() === 'android') {
        await LocalNotifications.createChannel({ id: CHANNEL, name: text.channel, importance: 3 });
      }
      await LocalNotifications.schedule({
        notifications: at.map((when, i) => ({
          id: FIRST_ID + i,
          title: text.title,
          body: text.body,
          channelId: CHANNEL,
          smallIcon: 'ic_stat_kartei',
          // A few minutes later is fine; exact alarms would need a special permission.
          isExactNotification: false,
          schedule: { at: when, allowWhileIdle: true },
        })),
      });
    },
  };
}

export const nativeShareEnv = appShareEnv({
  write: async (name, data, append) => {
    const file = { path: name, data, directory: Directory.Cache };
    if (append) await Filesystem.appendFile(file);
    else await Filesystem.writeFile(file);
  },
  uri: async (name) => (await Filesystem.getUri({ path: name, directory: Directory.Cache })).uri,
  save: async (path, name, mime) => (await KarteiFiles.save({ path, name, mime })).saved,
  remove: async (name) => {
    try {
      await Filesystem.deleteFile({ path: name, directory: Directory.Cache });
    } catch (e) {
      logger.warn('removing a temporary file failed', { err: e });
    }
  },
});
