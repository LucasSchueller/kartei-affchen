import { IS_APP } from '../platform/shell';

/** Local key: the user closed the "add to home screen" hint (device-local, never synced). */
export const INSTALL_HINT_KEY = 'kartei.installHint.dismissed';

export interface PlatformInfo {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** `navigator.standalone` (iOS) */
  iosStandalone?: boolean | undefined;
  /** `matchMedia('(display-mode: standalone)').matches` */
  displayModeStandalone: boolean;
}

/** iPhone, iPod and iPad (iPadOS 13+ reports itself as "MacIntel" with touch points). */
export function isIos(p: PlatformInfo): boolean {
  if (/iPhone|iPad|iPod/.test(p.userAgent)) return true;
  return p.platform === 'MacIntel' && p.maxTouchPoints > 1;
}

/** Installed to the home screen (or otherwise running as a standalone app). */
export function isStandalone(p: PlatformInfo): boolean {
  return p.iosStandalone === true || p.displayModeStandalone;
}

/**
 * Whether the app runs in a normal Safari tab on iOS, where Safari may delete website data
 * after seven days without use (concept 7). Other iOS browsers (Chrome, Firefox, Edge) cannot
 * install web apps on older iOS and also use WebKit storage rules, so the hint applies to them too.
 */
export function isIosBrowserTab(p: PlatformInfo): boolean {
  return isIos(p) && !isStandalone(p);
}

export function readPlatform(): PlatformInfo {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    userAgent: nav.userAgent,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    iosStandalone: nav.standalone,
    displayModeStandalone:
      IS_APP ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches),
  };
}

export function isHintDismissed(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return storage?.getItem(INSTALL_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

/** Returns false if the choice could not be saved (the hint then stays hidden this session only). */
export function dismissHint(storage: Pick<Storage, 'setItem'> | undefined): boolean {
  try {
    storage?.setItem(INSTALL_HINT_KEY, '1');
    return storage !== undefined;
  } catch {
    return false;
  }
}

export function shouldShowInstallHint(
  p: PlatformInfo,
  storage: Pick<Storage, 'getItem'> | undefined,
): boolean {
  return isIosBrowserTab(p) && !isHintDismissed(storage);
}
