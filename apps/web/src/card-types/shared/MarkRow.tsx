import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { Tappable } from './Tappable';

export interface MarkRowProps {
  head: ReactNode;
  /** Shown only while open. */
  children: ReactNode;
  open: boolean;
  failed: boolean;
  /** Marked as not known last time. */
  previous: boolean;
  onTap: () => void;
}

/** One coverable row of an explore card. State is told by text and shape, not colour alone. */
export function MarkRow({ head, children, open, failed, previous, onTap }: MarkRowProps) {
  const { t } = useTranslation();
  const tone = failed
    ? 'border-danger bg-danger-soft'
    : previous && !open
      ? 'border-dashed border-warning'
      : open
        ? 'border-success'
        : 'border-line';
  return (
    <Tappable
      onTap={onTap}
      data-testid="mark-row"
      data-state={failed ? 'failed' : open ? 'open' : 'hidden'}
      data-previous={previous || undefined}
      className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-[var(--ka-radius-m)] border-2 px-4 py-2 ${tone}`}
    >
      <div className="w-1/3 shrink-0 font-semibold break-words">{head}</div>
      <div className="min-w-0 flex-1">
        {open ? (
          <div className={failed ? 'font-medium' : 'ka-solution font-medium'}>{children}</div>
        ) : (
          <span className="block rounded-[var(--ka-radius-s)] bg-primary-soft px-3 py-1 text-center">
            <span aria-hidden="true">{'?'}</span>
            <span className="sr-only">{t('cardTypes.marks.hidden')}</span>
          </span>
        )}
        {previous && !open && <span className="sr-only">{t('cardTypes.marks.previous')}</span>}
      </div>
      {failed && (
        <span className="text-danger">
          <Icon name="circleX" size={24} />
          <span className="sr-only">{t('cardTypes.marks.failed')}</span>
        </span>
      )}
    </Tappable>
  );
}
