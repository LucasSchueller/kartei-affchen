import type { CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { Level } from '@kartei/stats';
import { rankOf } from '@kartei/ui';

/** Name and progress of a level. With `from` the bar grows from there to the current value. */
export function LevelBar({ level, from = 0 }: { level: Level; from?: number }) {
  const { t } = useTranslation();
  const percent = Math.round(level.progress * 100);
  const missing = level.next === null ? 0 : level.next - level.from;
  const have = Math.round(level.progress * missing);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{t(`rewards.levelName.${rankOf(level.level)}`)}</span>
        <span className="text-sm text-muted">{t('rewards.level', { level: level.level })}</span>
      </div>
      <div
        className="ka-level"
        role="progressbar"
        aria-label={t('rewards.levelProgress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span
          className="ka-level__fill"
          style={{ '--ka-from': from, '--ka-to': level.progress } as CSSProperties}
        />
      </div>
      <span className="text-left text-sm text-muted">
        {level.next === null
          ? t('rewards.levelMax')
          : t('rewards.levelNext', { count: missing - have })}
      </span>
    </div>
  );
}
