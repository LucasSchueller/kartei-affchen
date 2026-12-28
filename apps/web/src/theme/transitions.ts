import type { AreaName } from '@kartei/ui';
import { logger } from '../errors/logger';
import { motionAllowed } from './motionAllowed';

/** Direction of a page change; the animation of each lives in components.css. */
export type PageTransition = 'ka-forward' | 'ka-back' | 'ka-enter' | 'ka-leave';

/** Areas in the order of the tab bar; pages without an own path below the tab are listed too. */
const AREAS: readonly RegExp[] = [
  /^\/(decks|karten|notes|glossar|quellen|verknuepfungen|vorschlaege|sammlung)(\/|$)/,
  /^\/(planung|pruefungen|probeklausur)(\/|$)/,
  /^\/statistik(\/|$)/,
  /^\/(einstellungen|presets|daten|konto|admin|verbinden|fehlerbericht|impressum|datenschutz)(\/|$)/,
];
const AREA_NAMES: readonly AreaName[] = ['decks', 'planning', 'stats', 'settings'];
const TABS = /^\/(decks|planung|statistik|einstellungen)\/?$/;
const STUDY = /^\/study\//;

const areaOf = (path: string): number => AREAS.findIndex((area) => area.test(path));

/** The area whose colours a page wears; pages of no area look like the decks. */
export const areaName = (path: string): AreaName => AREA_NAMES[areaOf(path)] ?? 'decks';

/** How deep a page lies below its tab. */
function depthOf(path: string): number {
  return TABS.test(path) ? 0 : path.split('/').filter(Boolean).length;
}

/** Tabs slide sideways in their order, deeper pages come from the right, studying opens up. */
export function pageTransition(from: string, to: string): PageTransition {
  const studying = STUDY.test(to);
  if (studying !== STUDY.test(from)) return studying ? 'ka-enter' : 'ka-leave';
  const [a, b] = [areaOf(from), areaOf(to)];
  if (a !== b && a !== -1 && b !== -1) return b > a ? 'ka-forward' : 'ka-back';
  return depthOf(to) >= depthOf(from) ? 'ka-forward' : 'ka-back';
}

/**
 * Browsers that animate page changes but do not know types never ask `viewTransitionTypes`, so
 * every filter input and even switched off animations would fade. They change pages directly.
 */
export function supportsTransitionTypes(): boolean {
  return window.CSS?.supports?.('selector(:active-view-transition-type(a))') ?? false;
}

interface LocationChange {
  fromLocation?: { pathname: string };
  toLocation: { pathname: string };
  pathChanged: boolean;
}

/** For the router: no transition on the first page, for changed search values or without motion. */
export function viewTransitionTypes(change: LocationChange): PageTransition[] | false {
  if (!change.fromLocation || !change.pathChanged || !motionAllowed()) return false;
  return [pageTransition(change.fromLocation.pathname, change.toLocation.pathname)];
}

/**
 * A page change that starts before the previous animation is ready skips that one, and its `ready`
 * promise rejects. The router does not look at it, so every quick second tap would end up in the
 * error log. Failures of the page change itself still surface through `updateCallbackDone`.
 */
export function ignoreSkippedTransitions(doc: Document = document): void {
  if (typeof doc.startViewTransition !== 'function') return;
  const start = doc.startViewTransition.bind(doc);
  doc.startViewTransition = (...args) => {
    const transition = start(...args);
    transition.ready.catch((err: unknown) =>
      logger.debug('page transition skipped', { reason: String(err) }),
    );
    return transition;
  };
}
