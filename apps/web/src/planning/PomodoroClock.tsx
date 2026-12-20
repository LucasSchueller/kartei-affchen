import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionController } from '@kartei/session';
import { clockText, useWallClock } from './PomodoroBreak';

/** Small work-time display at the top of the study view; only while a work phase runs. */
export function PomodoroClock({ controller }: { controller: SessionController }) {
  const { t } = useTranslation();
  const state = useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
  );
  const timer = controller.getTimer();
  const running =
    timer?.phase === 'work' && state.status !== 'break' && state.status !== 'finished';
  const now = useWallClock(running);
  if (!timer || !running) return null;
  const remaining = Math.max(0, Date.parse(timer.startedAt) + timer.lengthMs - now);
  return (
    <p className="text-center text-sm text-muted" data-testid="pomodoro-clock">
      {remaining === 0
        ? t('pomodoro.clock.last')
        : t('pomodoro.clock.work', { time: clockText(remaining) })}
    </p>
  );
}
