import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureConnectRequest,
  clearConnectRequest,
  connectRequest,
  hasConnectRequest,
} from './pending';

const search = '?client_id=https%3A%2F%2Fclaude.ai%2Fmeta&state=0012345678901234567890&scope=a%20b';
const history = { state: null, replaceState: vi.fn() };

beforeEach(() => {
  history.replaceState.mockClear();
});
afterEach(() => {
  clearConnectRequest();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('request from Claude', () => {
  it('is kept unchanged and leaves the address bar', () => {
    captureConnectRequest({ pathname: '/verbinden', search }, history);
    // `state` must reach Claude exactly as sent, also when it looks like a number.
    expect(connectRequest()).toEqual({
      client_id: 'https://claude.ai/meta',
      state: '0012345678901234567890',
      scope: 'a b',
    });
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/verbinden');
  });

  it('ignores other pages and addresses without a request', () => {
    captureConnectRequest({ pathname: '/anmelden', search }, history);
    captureConnectRequest({ pathname: '/verbinden', search: '?error=access_denied' }, history);
    expect(hasConnectRequest()).toBe(false);
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it('expires after ten minutes', () => {
    vi.useFakeTimers();
    captureConnectRequest({ pathname: '/verbinden', search }, history);
    vi.advanceTimersByTime(9 * 60_000);
    expect(hasConnectRequest()).toBe(true);
    vi.advanceTimersByTime(2 * 60_000);
    expect(hasConnectRequest()).toBe(false);
  });

  it('works in memory when the browser blocks the storage', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    captureConnectRequest({ pathname: '/verbinden', search }, history);
    expect(connectRequest()?.['scope']).toBe('a b');
  });
});
