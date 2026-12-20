import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { explainSettings, type Deck, type Id, type Preset, type SettingSource } from '@kartei/core';
import { useStore } from '../store/StoreProvider';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { SettingField } from './SettingField';
import { FIELDS, GROUPS, describeSource } from './settingsMeta';

/** Used when an override is switched on for a value that is unset (unlimited retry rounds, steps that follow `learningSteps`). */
const OVERRIDE_FALLBACK: Record<string, unknown> = {
  maxRetryRounds: 3,
  filter: {},
  sessionSteps: ['1m', '10m'],
  orderDue: { order: 'due', subdeckMode: 'mixed' },
  timer: null,
};

/** Preset choice and per-setting overrides of one deck, with the origin of every value. */
export function DeckSettingsPanel({ deckId }: { deckId: Id }) {
  const { t } = useTranslation();
  const store = useStore();
  const decksLive = useLive((s) => s.decks.list(), []);
  const presetsLive = useLive((s) => s.presets.list(), []);
  const userLive = useLive((s) => s.settings.getUser(), []);
  const [error, setError] = useState(false);

  if (
    decksLive.status !== 'ready' ||
    presetsLive.status !== 'ready' ||
    userLive.status !== 'ready'
  ) {
    return null;
  }
  const decks = new Map<Id, Deck>(decksLive.value.map((d) => [d.id, d]));
  const presets = new Map<Id, Preset>(presetsLive.value.map((p) => [p.id, p]));
  const deck = decks.get(deckId);
  if (!deck) return null;
  const defaultPresetId = userLive.value.defaultPresetId;
  const explained = explainSettings(deckId, decks, presets, defaultPresetId);
  const overrides: Record<string, unknown> = { ...deck.overrides };
  const effective = Object.fromEntries(Object.entries(explained).map(([k, e]) => [k, e.value]));

  async function run(action: () => Promise<unknown>) {
    setError(false);
    try {
      await action();
    } catch (err) {
      logActionError('presets', err);
      setError(true);
    }
  }

  const danglingPreset = deck.presetId !== null && !presets.has(deck.presetId);

  /** Writes the whole overrides object; only the given key differs from before. */
  function setOverride(key: string, value: unknown) {
    const next = { ...overrides };
    if (value === undefined) delete next[key];
    else next[key] = value;
    // A preset that was deleted counts as "inherit"; the next change makes that explicit.
    const patch = danglingPreset ? { overrides: next, presetId: null } : { overrides: next };
    void run(() => store.decks.update(deckId, patch));
  }

  return (
    <section aria-labelledby="deck-settings-title" className="flex flex-col gap-4">
      <h3 id="deck-settings-title" className="text-xl font-semibold">
        {t('presets.deckSettings')}
      </h3>
      {error && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('presets.saveError')}
        </p>
      )}
      <label className="flex flex-col gap-1">
        <span className="font-medium">{t('presets.deckPreset')}</span>
        <select
          value={deck.presetId ?? ''}
          onChange={(e) =>
            void run(() => store.decks.update(deckId, { presetId: e.target.value || null }))
          }
          className="ka-input w-72 max-w-full"
        >
          {danglingPreset && (
            <option value={deck.presetId ?? ''}>{t('presets.deletedPreset')}</option>
          )}
          <option value="">
            {deck.parentId === null ? t('presets.inheritDefault') : t('presets.inheritParent')}
          </option>
          {presetsLive.value.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {GROUPS.map((group) => {
        const fields = FIELDS.filter(
          (f) => f.group === group && (!f.visible || f.visible(effective)),
        );
        return (
          <fieldset key={group} className="flex flex-col">
            <legend className="text-lg font-semibold">{t(`presets.group.${group}`)}</legend>
            {fields.map((def) => {
              const entry = (
                explained as Record<string, { value: unknown; source: SettingSource }>
              )[def.key];
              const overridden = overrides[def.key] !== undefined;
              const source = describeSource(entry?.source ?? { kind: 'default' }, {
                deck,
                decks,
                presets,
                defaultPresetId,
              });
              const fieldLabel = t(`presets.field.${def.key}.label`);
              return (
                <SettingField
                  key={def.key}
                  def={def}
                  value={entry?.value}
                  disabled={!overridden}
                  required
                  onCommit={(v) => setOverride(def.key, v)}
                >
                  <p className="text-sm text-muted" data-testid={`source-${def.key}`}>
                    {t('presets.source.label', { source: t(source.key, source.params) })}
                  </p>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={overridden}
                      aria-label={t('presets.override.switchFor', { field: fieldLabel })}
                      onChange={(e) =>
                        setOverride(
                          def.key,
                          e.target.checked
                            ? (entry?.value ?? OVERRIDE_FALLBACK[def.key])
                            : undefined,
                        )
                      }
                    />
                    {t('presets.override.switch')}
                  </label>
                </SettingField>
              );
            })}
          </fieldset>
        );
      })}
    </section>
  );
}
