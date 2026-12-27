import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, deckStyleVars } from '@kartei/ui';

/** Suggestions only: colors are user data, any #rrggbb value is allowed. */
export const COLOR_SUGGESTIONS = [
  { key: 'amber', hex: '#b45309' },
  { key: 'red', hex: '#b91c1c' },
  { key: 'green', hex: '#15803d' },
  { key: 'teal', hex: '#0f766e' },
  { key: 'blue', hex: '#1d4ed8' },
  { key: 'violet', hex: '#6d28d9' },
  { key: 'pink', hex: '#be185d' },
  { key: 'gray', hex: '#57534e' },
] as const;

export interface DeckEditorValue {
  name: string;
  color: string | undefined;
  icon: string | undefined;
}

export interface DeckEditorProps {
  mode: 'create' | 'createChild' | 'edit';
  initial?: Partial<DeckEditorValue>;
  /** Shown above the buttons, e.g. why saving failed. */
  notice?: ReactNode;
  /** Saving is under way: no second submit. */
  busy?: boolean;
  onSubmit: (value: DeckEditorValue) => void;
  onCancel: () => void;
}

export function DeckEditor({
  mode,
  initial,
  notice,
  busy = false,
  onSubmit,
  onCancel,
}: DeckEditorProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? '');
  const [color, setColor] = useState(initial?.color ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? '');
  const custom = color !== '' && !COLOR_SUGGESTIONS.some((c) => c.hex === color.toLowerCase());
  const nameValid = name.trim() !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!nameValid) return;
    onSubmit({
      name: name.trim(),
      color: color === '' ? undefined : color.toLowerCase(),
      icon: icon.trim() === '' ? undefined : icon.trim(),
    });
  }

  const title =
    mode === 'edit'
      ? t('deck.editTitle')
      : mode === 'create'
        ? t('deck.newTitle')
        : t('deck.newChildTitle');

  return (
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="deck-editor-title"
      onSubmit={submit}
      className="ka-dialog"
    >
      <h2 id="deck-editor-title" className="text-lg font-semibold">
        {title}
      </h2>
      <label className="flex flex-col gap-1">
        <span>{t('deck.name')}</span>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="ka-input"
        />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2">{t('deck.color')}</legend>
        <div className="ka-swatches">
          <button
            type="button"
            aria-label={t('deck.noColor')}
            aria-pressed={color === ''}
            onClick={() => setColor('')}
            className="ka-swatch ka-swatch--none"
          >
            <Icon name={color === '' ? 'check' : 'x'} size={20} />
          </button>
          {COLOR_SUGGESTIONS.map((c) => {
            const chosen = color.toLowerCase() === c.hex;
            return (
              <button
                key={c.key}
                type="button"
                aria-label={t(`color.${c.key}`)}
                aria-pressed={chosen}
                onClick={() => setColor(c.hex)}
                style={{ backgroundColor: c.hex }}
                className="ka-swatch"
              >
                {chosen && <Icon name="check" size={20} />}
              </button>
            );
          })}
          <label
            className="ka-swatch ka-swatch--custom"
            data-chosen={custom || undefined}
            style={custom ? deckStyleVars(color) : undefined}
          >
            <Icon name={custom ? 'check' : 'palette'} size={20} />
            <input
              type="color"
              aria-label={t('deck.customColor')}
              value={color === '' ? '#1d4ed8' : color}
              onChange={(e) => setColor(e.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span>{t('deck.icon')}</span>
        <input
          value={icon}
          maxLength={8}
          onChange={(e) => setIcon(e.target.value)}
          className="ka-input w-24"
        />
      </label>
      {notice}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={busy || !nameValid} className="ka-btn ka-btn--primary">
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
