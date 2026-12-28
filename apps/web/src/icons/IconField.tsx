import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalScrim } from '../a11y/ModalScrim';
import { DeckTile } from './DeckTile';
import { IconPicker } from './IconPicker';

export interface IconFieldProps {
  /** `<pack>:<name>`, any short text (emoji) or empty. */
  value: string;
  onChange: (value: string) => void;
  /** Used for suggestions. */
  deckName: string;
  /** Deck colour for the preview, a valid hex value. */
  color?: string | undefined;
  /** Missing for a new deck. */
  deckId?: string | undefined;
}

/** Form field for a deck symbol: preview, button that opens the picker, and remove. */
export function IconField({ value, onChange, deckName, color, deckId }: IconFieldProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend>{t('deck.icon')}</legend>
      <div className="flex flex-wrap items-center gap-3">
        <DeckTile id={deckId} color={color} icon={value || undefined} className="size-12" />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="ka-btn ka-btn--secondary ka-btn--compact"
        >
          {value ? t('iconPicker.change') : t('iconPicker.choose')}
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="ka-btn ka-btn--secondary ka-btn--compact"
          >
            {t('iconPicker.remove')}
          </button>
        )}
      </div>
      {open && (
        <ModalScrim onClose={() => setOpen(false)}>
          <IconPicker
            value={value}
            deckName={deckName}
            onClose={() => setOpen(false)}
            onSelect={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        </ModalScrim>
      )}
    </fieldset>
  );
}
