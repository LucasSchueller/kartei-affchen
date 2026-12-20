import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { logActionError } from '../errors/logAction';
import { ImageInput } from '../media/ImageInput';
import { useMediaUrls } from '../media/urls';
import { SourceRefsEditor } from '../sources/SourceRefsEditor';
import { parseEntryForm, type EntryFormValues, type EntryInput } from './form';

/** Editor of one glossary entry: term, synonyms, Latin form, short and long text, sources, image. */
export function EntryForm({
  initial,
  onSubmit,
  onCancel,
}: {
  initial: EntryFormValues;
  onSubmit: (value: EntryInput) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initial);
  const [termMissing, setTermMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const { resolve } = useMediaUrls(values.image ? [values.image] : []);
  const image = values.image ? resolve(values.image) : undefined;
  const set = <K extends keyof EntryFormValues>(key: K, value: EntryFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailed(false);
    const parsed = parseEntryForm(values);
    if (!parsed.ok) {
      setTermMissing(true);
      return;
    }
    setTermMissing(false);
    try {
      await onSubmit(parsed.value);
    } catch (err) {
      logActionError('glossary', err);
      setFailed(true);
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      noValidate
      aria-label={t('glossary.entryForm')}
      className="ka-card flex flex-col gap-3 p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          {t('glossary.fields.term')}
          <input
            value={values.term}
            onChange={(e) => set('term', e.target.value)}
            className="ka-input"
            aria-invalid={termMissing || undefined}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('glossary.fields.latin')}
          <input
            value={values.latin}
            onChange={(e) => set('latin', e.target.value)}
            className="ka-input"
          />
        </label>
        {termMissing && (
          <p role="alert" className="text-sm text-danger sm:col-span-2">
            {t('glossary.errors.termRequired')}
          </p>
        )}
        <label className="flex flex-col gap-1 sm:col-span-2">
          {t('glossary.fields.synonyms')}
          <input
            value={values.synonyms}
            onChange={(e) => set('synonyms', e.target.value)}
            placeholder={t('glossary.fields.synonymsHint')}
            className="ka-input"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          {t('glossary.fields.short')}
          <textarea
            rows={2}
            value={values.short}
            onChange={(e) => set('short', e.target.value)}
            className="ka-input"
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-2">
          {t('glossary.fields.long')}
          <textarea
            rows={4}
            value={values.long}
            onChange={(e) => set('long', e.target.value)}
            className="ka-input"
          />
        </label>
      </div>
      <SourceRefsEditor value={values.sources} onChange={(next) => set('sources', next)} />
      <div className="flex flex-col gap-2">
        <h3 className="font-medium">{t('glossary.fields.image')}</h3>
        {image && (
          <img src={image} alt={values.term} className="max-h-40 self-start rounded-ka-m" />
        )}
        {values.image ? (
          <div>
            <button
              type="button"
              onClick={() => set('image', undefined)}
              className="ka-btn ka-btn--secondary gap-2"
            >
              <Icon name="trash" size={16} />
              {t('glossary.fields.removeImage')}
            </button>
          </div>
        ) : (
          <ImageInput onImage={(media) => set('image', media.id)} />
        )}
      </div>
      {failed && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('glossary.saveError')}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="ka-btn ka-btn--primary">
          {t('common.save')}
        </button>
        <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}
