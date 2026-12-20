import { onStudyEnded } from '../offline/studyGate';
import type { TriggerEnv } from './domTriggers';

/** The real browser environment for {@link attachSyncTriggers}. */
export const browserTriggerEnv: TriggerEnv = {
  addWindowListener: (t, fn) => window.addEventListener(t, fn),
  removeWindowListener: (t, fn) => window.removeEventListener(t, fn),
  addDocumentListener: (t, fn) => document.addEventListener(t, fn),
  removeDocumentListener: (t, fn) => document.removeEventListener(t, fn),
  visibilityState: () => document.visibilityState,
  onSessionEnded: onStudyEnded,
};
