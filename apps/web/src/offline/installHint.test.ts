import { describe, expect, it } from 'vitest';
import {
  INSTALL_HINT_KEY,
  dismissHint,
  isIosBrowserTab,
  shouldShowInstallHint,
  type PlatformInfo,
} from './installHint';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';

function info(over: Partial<PlatformInfo> = {}): PlatformInfo {
  return {
    userAgent: IPHONE,
    platform: 'iPhone',
    maxTouchPoints: 5,
    displayModeStandalone: false,
    ...over,
  };
}

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

describe('install hint', () => {
  it('shows in an iPhone Safari tab', () => {
    expect(isIosBrowserTab(info())).toBe(true);
  });

  it('recognises iPadOS reporting itself as a Mac', () => {
    const ipad = info({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel' });
    expect(isIosBrowserTab(ipad)).toBe(true);
    expect(isIosBrowserTab({ ...ipad, maxTouchPoints: 0 })).toBe(false);
  });

  it('stays hidden when installed (navigator.standalone or display-mode)', () => {
    expect(isIosBrowserTab(info({ iosStandalone: true }))).toBe(false);
    expect(isIosBrowserTab(info({ displayModeStandalone: true }))).toBe(false);
  });

  it('stays hidden on desktop and Android', () => {
    expect(
      isIosBrowserTab(info({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux' })),
    ).toBe(false);
    expect(
      isIosBrowserTab(
        info({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120', platform: 'Linux armv81' }),
      ),
    ).toBe(false);
  });

  it('remembers the dismissal locally', () => {
    const storage = memory();
    expect(shouldShowInstallHint(info(), storage)).toBe(true);
    expect(dismissHint(storage)).toBe(true);
    expect(storage.getItem(INSTALL_HINT_KEY)).toBe('1');
    expect(shouldShowInstallHint(info(), storage)).toBe(false);
  });

  it('survives blocked storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(shouldShowInstallHint(info(), broken)).toBe(true);
    expect(dismissHint(broken)).toBe(false);
    expect(dismissHint(undefined)).toBe(false);
  });
});
