import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, Progress } from '@kartei/ui';
import type { ControllerState, SessionController } from '@kartei/session';
import { useDialogFocus } from '../a11y/useDialogFocus';
import { Mascot } from '../theme/mascot';
import { MonkeySaying } from '../theme/Saying';

type BreakState = Extract<ControllerState, { status: 'break' }>;

/** Remaining time as m:ss. */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Wall-clock ticker: the time comes from `Date`, so background tabs do not drift (ADR 0019 section 7). */
export function useWallClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

/** Pomodoro break: the session rests, remaining time, skip or add 5 minutes. */
export function PomodoroBreak({
  state,
  controller,
}: {
  state: BreakState;
  controller: SessionController;
}) {
  const { t } = useTranslation();
  const now = useWallClock(true);
  const endsAt = Date.parse(state.endsAt);
  const remaining = Math.max(0, endsAt - now);
  const over = remaining === 0;
  const length = controller.getTimer()?.lengthMs ?? Math.max(remaining, 1);
  const blocked = state.saveError !== null;
  const focus = useDialogFocus();
  return (
    <Dialog
      ref={focus.ref}
      onKeyDown={focus.onKeyDown}
      labelledBy="pomodoro-break-title"
      aria-modal="true"
      className="ka-glass flex flex-col items-center gap-3 px-5 py-6 text-center"
    >
      <Mascot mood="rest" size={120} label={t('aeffchen.rest')} />
      <MonkeySaying pool="wait" />
      <h3 id="pomodoro-break-title" className="text-lg font-semibold">
        {over ? t('pomodoro.break.overTitle') : t('pomodoro.break.title')}
      </h3>
      <p className="font-mono text-2xl" data-testid="pomodoro-remaining">
        {over ? t('pomodoro.break.overClock') : clockText(remaining)}
      </p>
      <div className="w-full max-w-xs">
        <Progress
          label={t('pomodoro.break.progress')}
          done={Math.min(length, Math.max(0, length - remaining))}
          total={length}
        />
      </div>
      <p className="max-w-xs text-sm text-muted">
        {over ? t('pomodoro.break.overHint') : t('pomodoro.break.hint')}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.skipBreak()}
          className={over ? 'ka-btn ka-btn--primary ka-btn--l' : 'ka-btn ka-btn--secondary'}
        >
          {over ? t('pomodoro.break.continue') : t('pomodoro.break.skip')}
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => void controller.extendBreak()}
          className="ka-btn ka-btn--glass"
        >
          {t('pomodoro.break.extend')}
        </button>
      </div>
    </Dialog>
  );
}
