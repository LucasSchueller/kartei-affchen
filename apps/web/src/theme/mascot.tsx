import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Aeffchen, readMascotEnabled, writeMascotEnabled, type AeffchenProps } from '@kartei/ui';

const CHANGE_EVENT = 'kartei:mascot-change';

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// Kept in memory as well, so the choice also works for this session when storage is blocked.
let current: boolean | undefined;

function getSnapshot(): boolean {
  current ??= readMascotEnabled(storage());
  return current;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = () => {
    current = readMascotEnabled(storage());
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether the monkey is shown; stored on this device only, like the theme. */
export function useMascotEnabled(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribe, getSnapshot, () => true);
  const set = (value: boolean) => {
    current = value;
    writeMascotEnabled(storage(), value);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  };
  return [enabled, set];
}

/** The monkey, unless the user switched it off. Use this instead of `Aeffchen` everywhere. */
export function Mascot(props: AeffchenProps) {
  const [enabled] = useMascotEnabled();
  return enabled ? <Aeffchen {...props} /> : null;
}

export function MascotToggle() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useMascotEnabled();
  return (
    <label className="flex items-center gap-2 text-secondary">
      <input
        type="checkbox"
        checked={enabled}
        onChange={(e) => setEnabled(e.target.checked)}
        className="size-5 accent-[var(--ka-primary)]"
      />
      <span className="sr-only">{t('mascot.show')}</span>
    </label>
  );
}
