import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { cardTypeRegistry } from '../card-types/registry';
import { cardTypeIcon } from '../card-types/registry';
import { IconTile, RowText } from '../settings/rows';
import { SettingsShell } from '../settings/SettingsShell';

/** `/einstellungen/kartentypen`: every card type with one line what it does. */
export function CardTypesPage() {
  const { t } = useTranslation();
  return (
    <SettingsShell title={t('demo.title')} intro={t('demo.intro')}>
      <ul className="ka-card ka-list">
        {cardTypeRegistry.list().map((def) => (
          <li key={def.id}>
            <Link
              to="/einstellungen/kartentypen/$typeId"
              params={{ typeId: def.id }}
              className="ka-row"
            >
              <IconTile name={cardTypeIcon(def.icon)} />
              <RowText title={t(def.labelKey)} hint={t(`demo.types.${def.id}.short`)} />
              <Icon name="chevron" size={20} className="flex-none text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </SettingsShell>
  );
}
