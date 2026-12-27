import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { cardTypeIcon, cardTypeRegistry } from './registry';

/** Card type at a glance: its own icon with its name. The same wherever a card is listed or shown. */
export function CardTypeLabel({ typeId }: { typeId: string }) {
  const { t } = useTranslation();
  const def = cardTypeRegistry.get(typeId);
  return (
    <span className="ka-type-label" data-testid="card-type">
      <span className="ka-type-label__icon">
        <Icon name={def ? cardTypeIcon(def.icon) : 'info'} size={18} />
      </span>
      {def ? t(def.labelKey) : t('browser.unknownType', { type: typeId })}
    </span>
  );
}
