import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

/** Flag that sets or removes the user's own mark of a card; filled while the card is marked. */
export function MarkButton({
  marked,
  name,
  disabled = false,
  onToggle,
}: {
  marked: boolean;
  /** Names the card for screen readers where several are listed. */
  name?: string;
  disabled?: boolean;
  onToggle: (marked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-pressed={marked}
      aria-label={name === undefined ? t('mark.card') : t('mark.named', { name })}
      disabled={disabled}
      className={`ka-btn ka-btn--${name === undefined ? 'glass' : 'quiet'} ka-btn--icon ka-flag shrink-0`}
      onClick={() => onToggle(!marked)}
    >
      <Icon name="flag" size={20} />
    </button>
  );
}
