import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { EditSheet } from '../a11y/EditSheet';
import { Disclosure } from '../settings/Disclosure';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { ImageInput } from '../media/ImageInput';
import { useMediaUrls } from '../media/urls';
import { SourceRefsEditor } from '../sources/SourceRefsEditor';
import { parseEntryForm, type EntryFormValues, type EntryInput } from './form';

/** Editor of one glossary entry: term, synonyms, Latin form, short and long text, sources, image. */
export function EntryForm({
  initial,
  onSubmit,
  onCancel,
  onDelete,
}: {
  initial: EntryFormValues;
  onSubmit: (value: EntryInput) => Promise<void>;
  onCancel: () => void;
  /** Missing for a new entry. */
  onDelete?: () => void;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initial);
  const [termMissing, setTermMissing] = useState(false);
  const { error, runOnce, busy } = useAction('glossary');
  const { resolve } = useMediaUrls(values.image ? [values.image] : []);
  const image = values.image ? resolve(values.image) : undefined;
  const set = <K extends keyof EntryFormValues>(key: K, value: EntryFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  async function submit() {
    const parsed = parseEntryForm(values);
    if (!parsed.ok) {
      setTermMissing(true);
      return;
    }
    setTermMissing(false);
    await runOnce(() => onSubmit(parsed.value));
  }

  const lines = (key: 'short' | 'long', rows: number) => (
    <label className="ka-field">
      <span className="ka-field__name">{t(`glossary.fields.${key}`)}</span>
      <textarea
        rows={rows}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className="ka-input"
      />
    </label>
  );
  const none = t('note.detail.none');
  return (
    <EditSheet
      title={t(onDelete ? 'glossary.entryForm' : 'glossary.entries.create')}
      busy={busy}
      onClose={onCancel}
      onSubmit={() => void submit()}
    >
      <label className="ka-field">
        <span className="ka-field__name">{t('glossary.fields.term')}</span>
        <input
          value={values.term}
          onChange={(e) => set('term', e.target.value)}
          className="ka-input"
          aria-invalid={termMissing || undefined}
        />
      </label>
      {termMissing && (
        <p role="alert" className="text-sm text-danger">
          {t('glossary.errors.termRequired')}
        </p>
      )}
      {lines('short', 2)}
      {lines('long', 3)}
      <div className="ka-list ka-sheet__rows">
        <Disclosure
          icon="glossary"
          title={t('glossary.more.names')}
          summary={[values.latin, values.synonyms].filter((v) => v.trim()).join(' · ') || none}
        >
          <div className="flex flex-col gap-3 pb-2">
            <label className="ka-field">
              <span className="ka-field__name">{t('glossary.fields.latin')}</span>
              <input
                value={values.latin}
                onChange={(e) => set('latin', e.target.value)}
                className="ka-input"
              />
            </label>
            <label className="ka-field">
              <span className="ka-field__name">{t('glossary.fields.synonyms')}</span>
              <input
                value={values.synonyms}
                onChange={(e) => set('synonyms', e.target.value)}
                placeholder={t('glossary.fields.synonymsHint')}
                className="ka-input"
              />
            </label>
          </div>
        </Disclosure>
        <Disclosure
          icon="bookOpen"
          title={t('note.sources.title')}
          summary={
            values.sources.length > 0
              ? t('note.detail.sources', { count: values.sources.length })
              : none
          }
        >
          <div className="pb-2">
            <SourceRefsEditor value={values.sources} onChange={(next) => set('sources', next)} />
          </div>
        </Disclosure>
        <Disclosure
          icon="image"
          title={t('glossary.fields.image')}
          summary={values.image ? t('glossary.more.hasImage') : t('glossary.more.noImage')}
        >
          <div className="flex flex-col items-start gap-2 pb-2">
            {image && <img src={image} alt={values.term} className="max-h-40 rounded-ka-m" />}
            {values.image ? (
              <button
                type="button"
                onClick={() => set('image', undefined)}
                className="ka-action ka-action--danger"
              >
                <Icon name="trash" size={20} />
                {t('glossary.fields.removeImage')}
              </button>
            ) : (
              <ImageInput onImage={(media) => set('image', media.id)} />
            )}
          </div>
        </Disclosure>
      </div>
      <ActionErrorNotice error={error} lead={t('glossary.saveError')} />
      {onDelete && (
        <button type="button" onClick={onDelete} className="ka-action ka-action--danger self-start">
          <Icon name="trash" size={20} />
          {t('glossary.more.delete')}
        </button>
      )}
    </EditSheet>
  );
}
