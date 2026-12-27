import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { SwitchRow } from '../settings/rows';

export const REWARDS_STORAGE_KEY = 'kartei.rewards';
const listeners = new Set<() => void>();
// Kept in memory as well, so the choice also works for this session when storage is blocked.
let current: boolean | undefined;

function read(): boolean {
  try {
    return window.localStorage.getItem(REWARDS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Returns false if storage is unavailable; the choice then lasts for this session only. */
function write(value: boolean): boolean {
  try {
    window.localStorage.setItem(REWARDS_STORAGE_KEY, value ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}

function getSnapshot(): boolean {
  current ??= read();
  return current;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = () => {
    current = read();
    onChange();
  };
  listeners.add(onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether bananas, levels and badges are shown; stored on this device only, like the monkey. */
export function useRewardsEnabled(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, () => true);
  const set = (value: boolean) => {
    current = value;
    write(value);
    for (const listener of listeners) listener();
  };
  return [enabled, set];
}

export function RewardsToggle() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useRewardsEnabled();
  return (
    <SwitchRow
      icon="award"
      title={t('rewards.show')}
      hint={t('rewards.showHint')}
      checked={enabled}
      onChange={setEnabled}
    />
  );
}
