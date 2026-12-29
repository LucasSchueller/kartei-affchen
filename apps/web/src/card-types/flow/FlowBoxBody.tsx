import type { FlowBox } from '@kartei/card-types';
import { Icon, inkOn } from '@kartei/ui';
import type { CSSProperties, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Tappable } from '../shared/Tappable';

export interface FlowBoxState {
  open: boolean;
  failed: boolean;
  previous: boolean;
}

/** Text colour for a box, `dark` instead of the usual dark one; colours are user data, an unusable one leaves the neutral look. */
export function groundOf(color: string | undefined, dark?: string): CSSProperties {
  if (color === undefined) return {};
  try {
    const ink = inkOn(color);
    return {
      '--flow-ground': color,
      '--flow-ink': dark !== undefined && ink !== '#FFFFFF' ? dark : ink,
    } as CSSProperties;
  } catch {
    return {};
  }
}

/** One box in either view: covered, turned over or marked; a given one cannot be tapped. */
export function FlowBoxFrame({
  box,
  n,
  state,
  className,
  style,
  onTap,
  before,
  text,
}: {
  box: FlowBox;
  n: number;
  state: FlowBoxState;
  className: string;
  style: CSSProperties;
  onTap: () => void;
  before?: ReactNode;
  /** The text keeps its room while the box is covered. */
  text: ReactNode;
}) {
  const { t } = useTranslation();
  const { open, failed, previous } = state;
  const body = (
    <>
      {before}
      {box.text.trim() !== '' && <span className="sr-only">{t('cardTypes.flow.box', { n })}</span>}
      {text}
      {!open && (
        <span className="ka-flow-cover">
          <span aria-hidden="true">{'?'}</span>
          <span className="sr-only">
            {t('cardTypes.marks.hidden')}
            {previous && `, ${t('cardTypes.marks.previous')}`}
          </span>
        </span>
      )}
      {failed && (
        <span className="ka-flow-failed">
          <Icon name="x" size={16} />
          <span className="sr-only">{t('cardTypes.marks.failed')}</span>
        </span>
      )}
    </>
  );
  const shared = { className, style, 'data-testid': 'flow-box' };
  return box.given ? (
    <div {...shared} data-state="given">
      {body}
    </div>
  ) : (
    <Tappable
      {...shared}
      onTap={onTap}
      data-pan-ignore
      data-state={failed ? 'failed' : open ? 'open' : 'hidden'}
      data-previous={previous || undefined}
    >
      {body}
    </Tappable>
  );
}
