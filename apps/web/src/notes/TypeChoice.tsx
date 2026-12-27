import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { Sheet } from '../a11y/Sheet';
import { cardTypeIcon, cardTypeRegistry } from '../card-types/registry';

/** Card type of a new card: its name at the top of the editor opens the list of all types. */
export function TypeChoice({
  typeId,
  onType,
}: {
  typeId: string;
  onType: (typeId: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const types = cardTypeRegistry.list();
  const current = types.find((def) => def.id === typeId);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        title={t('note.type')}
        onClick={() => setOpen(true)}
        className="ka-type-choice"
      >
        <span className="sr-only">{t('note.type')}</span>
        {current && <Icon name={cardTypeIcon(current.icon)} size={18} className="flex-none" />}
        <span className="truncate">{current && t(current.labelKey)}</span>
        <Icon name="down" size={16} className="flex-none" />
      </button>
      {open && (
        <Sheet
          title={t('note.type')}
          closeLabel={t('common.cancel')}
          onClose={() => setOpen(false)}
        >
          <div className="ka-type-grid">
            {types.map((def) => (
              <button
                key={def.id}
                type="button"
                aria-pressed={def.id === typeId}
                {...(def.id === typeId ? { 'data-autofocus': true } : {})}
                onClick={() => {
                  onType(def.id);
                  setOpen(false);
                }}
                className="ka-type-tile"
              >
                <Icon name={cardTypeIcon(def.icon)} size={22} className="flex-none" />
                {t(def.labelKey)}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}
