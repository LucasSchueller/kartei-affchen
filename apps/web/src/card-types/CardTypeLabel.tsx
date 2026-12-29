import { useTranslation } from 'react-i18next';
import { Icon, iconHue } from '@kartei/ui';
import { cardTypeIcon, cardTypeRegistry } from './registry';

/** Card type at a glance: its own icon with its name. The same wherever a card is listed or shown. */
export function CardTypeLabel({
  typeId,
  iconOnly = false,
}: {
  typeId: string;
  /** In long lists: the name is only read out and shown on hover. */
  iconOnly?: boolean;
}) {
  const { t } = useTranslation();
  const def = cardTypeRegistry.get(typeId);
  const name = def ? t(def.labelKey) : t('browser.unknownType', { type: typeId });
  const icon = def ? cardTypeIcon(def.icon) : 'info';
  return (
    <span
      className="ka-type-label"
      data-hue={iconHue(icon)}
      title={iconOnly ? name : undefined}
      data-testid="card-type"
    >
      <span className="ka-type-label__icon">
        <Icon name={icon} size={18} />
      </span>
      {iconOnly ? <span className="sr-only">{name}</span> : name}
    </span>
  );
}
