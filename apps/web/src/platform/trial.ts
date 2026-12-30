import { renderFailure } from '../errors/renderFailure';
import { reportAppFailed, reportAppReady } from './appUpdate';

/** So long the app must stay up before a new version counts as working (ADR 0043). */
export const SETTLED_MS = 3_000;

/**
 * Tells the native part how the start went: once, either at the first error view or when none
 * appeared. Decided within seconds, so going back never interrupts a study session.
 */
export function watchStart(): () => void {
  let stop = (): void => undefined;
  const decide = (report: () => void) => (): void => {
    stop();
    report();
  };
  const failed = decide(reportAppFailed);
  const timer = setTimeout(decide(reportAppReady), SETTLED_MS);
  const unsubscribe = renderFailure.subscribe(failed);
  stop = () => {
    clearTimeout(timer);
    unsubscribe();
  };
  if (renderFailure.get()) failed();
  return () => stop();
}
