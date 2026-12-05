import { useState, type FormEvent } from 'react';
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
  onSubmit: (value: DeckEditorValue) => void;
  onCancel: () => void;
}

export function DeckEditor({ mode, initial, onSubmit, onCancel }: DeckEditorProps) {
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
      className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white p-4 shadow"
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
          className="rounded border border-stone-400 px-2 py-1"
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
              className="h-7 w-7 rounded-full border-2 border-white outline outline-1 outline-stone-400 aria-pressed:outline-2 aria-pressed:outline-stone-900"
            />
          ))}
          <button
            type="button"
            onClick={() => setColor('')}
            className="rounded border border-stone-400 px-2 text-sm"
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
            className="w-32 rounded border border-stone-400 px-2 py-1 font-mono"
          />
        </label>
        {!colorValid && (
          <p role="alert" className="text-sm text-red-700">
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
          className="w-24 rounded border border-stone-400 px-2 py-1"
        />
      </label>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-stone-400 px-3 py-1"
        >
          {t('common.cancel')}
        </button>
        <button
          type="submit"
          disabled={!nameValid || !colorValid}
          className="rounded bg-amber-700 px-3 py-1 text-white disabled:opacity-50"
        >
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}
