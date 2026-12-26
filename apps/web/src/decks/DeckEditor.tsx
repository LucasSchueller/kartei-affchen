import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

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

const HEX = /^#[0-9a-fA-F]{6}$/;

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
  /** Offers archiving the deck (edit mode only). */
  onArchive?: () => void;
}

export function DeckEditor({
  mode,
  initial,
  notice,
  busy = false,
  onSubmit,
  onCancel,
  onArchive,
}: DeckEditorProps) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial?.name ?? '');
  const [color, setColor] = useState(initial?.color ?? '');
  const [icon, setIcon] = useState(initial?.icon ?? '');
  const colorValid = color === '' || HEX.test(color);
  const nameValid = name.trim() !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!nameValid || !colorValid) return;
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
        <legend>{t('deck.color')}</legend>
        <div className="flex flex-wrap gap-2">
          {COLOR_SUGGESTIONS.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={t(`color.${c.key}`)}
              aria-pressed={color.toLowerCase() === c.hex}
              onClick={() => setColor(c.hex)}
              style={{ backgroundColor: c.hex }}
              className="h-11 w-11 rounded-full border-2 border-surface outline outline-1 outline-line aria-pressed:outline-2 aria-pressed:outline-fg"
            />
          ))}
          <button
            type="button"
            onClick={() => setColor('')}
            className="ka-btn ka-btn--secondary ka-btn--compact"
          >
            {t('deck.noColor')}
          </button>
        </div>
        <label className="flex flex-col gap-1">
          <span>{t('deck.colorHex')}</span>
          <input
            value={color}
            onChange={(e) => setColor(e.target.value)}
            placeholder={t('deck.colorHexPlaceholder')}
            aria-invalid={!colorValid}
            className="ka-input w-32 font-mono"
          />
        </label>
        {!colorValid && (
          <p role="alert" className="text-sm text-danger">
            {t('deck.colorInvalid')}
          </p>
        )}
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
      {onArchive && (
        <div className="flex flex-col items-start gap-1">
          <button type="button" onClick={onArchive} className="ka-btn ka-btn--secondary">
            {t('deck.archive.action')}
          </button>
          <p className="text-sm text-muted">{t('deck.archive.hint')}</p>
        </div>
      )}
      {notice}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          disabled={busy || !nameValid || !colorValid}
          className="ka-btn ka-btn--primary"
        >
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
