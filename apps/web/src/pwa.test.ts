import { beforeEach, expect, it, vi } from 'vitest';

const update = vi.fn(() => Promise.resolve());
let registered: (url: string, r: unknown) => void = () => undefined;
vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: { onRegisteredSW: typeof registered }) => {
    registered = o.onRegisteredSW;
    return update;
  },
}));

const reload = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('location', { reload });
});

it('reloads at once when no new version is waiting', async () => {
  const { setupPwa } = await import('./pwa');
  setupPwa(() => undefined).reload();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
});

it('activates a waiting version and reloads even if that one never takes over', async () => {
  vi.useFakeTimers();
  const { setupPwa } = await import('./pwa');
  const pwa = setupPwa(() => undefined);
  registered('/sw.js', { waiting: {} });
  pwa.reload();
  expect(update).toHaveBeenCalledWith(true);
  expect(reload).not.toHaveBeenCalled();
  vi.advanceTimersByTime(3_000);
  expect(reload).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
