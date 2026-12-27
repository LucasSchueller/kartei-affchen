import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';

const LOOKUPS = [
  { to: '/glossar', icon: 'glossary', label: 'lookups.glossary' },
  { to: '/quellen', icon: 'bookOpen', label: 'lookups.sources' },
  { to: '/verknuepfungen', icon: 'network', label: 'lookups.links' },
] as const;

/** Content that belongs to all decks: glossary, sources and the network of links. */
export function Lookups() {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('lookups.title')} className="flex flex-col gap-3">
      <h3 className="text-xl font-semibold">{t('lookups.title')}</h3>
      <div className="grid grid-cols-3 gap-2">
        {LOOKUPS.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="ka-card ka-focusable flex flex-col items-center gap-2 px-2 py-4 text-center text-sm font-medium text-fg no-underline"
          >
            <span className="ka-icon-tile">
              <Icon name={item.icon} size={20} />
            </span>
            {t(item.label)}
          </Link>
        ))}
      </div>
    </nav>
  );
}
