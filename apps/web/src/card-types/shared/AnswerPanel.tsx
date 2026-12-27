import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

export interface AnswerPanelProps {
  /** Heading and accessible name; default "Antwort". */
  label?: string;
  children: ReactNode;
  'data-testid'?: string;
}

/**
 * The solution of a card. Every card type shows it the same way (green frame, heading with a check
 * mark), so it never has to be searched for or told apart from the question by text size.
 */
export function AnswerPanel({ label, children, ...rest }: AnswerPanelProps) {
  const { t } = useTranslation();
  const name = label ?? t('study.answer');
  return (
    <section aria-label={name} className="ka-answer ka-reveal" data-answer="" {...rest}>
      <h3 className="ka-answer__label">
        <Icon name="circleCheck" size={16} />
        {name}
      </h3>
      <div className="ka-answer__body">{children}</div>
    </section>
  );
}
