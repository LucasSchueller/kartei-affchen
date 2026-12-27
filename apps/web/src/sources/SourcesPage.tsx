import { HeaderBack } from '../HeaderBack';
import { useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Dialog, Icon } from '@kartei/ui';
import type { Id, KarteiStore, Source } from '@kartei/core';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { logActionError } from '../errors/logAction';
import { useAction } from '../errors/useAction';
import { Disclosure } from '../settings/Disclosure';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import {
  EMPTY_SOURCE_FORM,
  formFromSource,
  parseSourceForm,
  sourcePatch,
  type SourceFormErrors,
  type SourceFormField,
  type SourceInput,
  type SourceFormValues,
} from './form';
import { sourceTitle } from './inline';
import { cardsCiting, reviewQuery, versionChanged } from './review';
import { setReviewNeeded } from '../browser/actions';
import { usePageTitle } from '../pageTitle';

const FIELDS: readonly {
  name: keyof SourceFormValues;
  mode?: 'numeric';
  wide?: boolean;
}[] = [
  { name: 'short' },
  { name: 'title', wide: true },
  { name: 'edition' },
  { name: 'year', mode: 'numeric' },
  { name: 'version', wide: true },
];

/** Rarely needed; they wait behind a collapsed row. */
const MORE_FIELDS: typeof FIELDS = [{ name: 'pageOffset', mode: 'numeric' }, { name: 'license' }];

interface FormProps {
  initial: SourceFormValues;
  /** Existing sources besides the edited one (short names stay unique). */
  others: readonly Source[];
  onSubmit: (value: SourceInput) => Promise<void>;
  onCancel: () => void;
}

function SourceFields({
  fields,
  values,
  errors,
  onChange,
}: {
  fields: typeof FIELDS;
  values: SourceFormValues;
  errors: SourceFormErrors;
  onChange: (values: SourceFormValues) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map(({ name, mode, wide }) => {
        const error = (errors as Partial<Record<string, string>>)[name as SourceFormField];
        const hintId = `source-${name}-hint`;
        return (
          <div key={name} className={`flex flex-col gap-1${wide ? ' sm:col-span-2' : ''}`}>
            <label className="flex flex-col gap-1">
              {t(`sources.fields.${name}`)}
              <input
                value={values[name]}
                onChange={(e) => onChange({ ...values, [name]: e.target.value })}
                className="ka-input"
                {...(mode ? { inputMode: mode } : {})}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? hintId : undefined}
              />
            </label>
            {error && (
              <span id={hintId} role="alert" className="text-sm text-danger">
                {t(`sources.errors.${error}`)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SourceForm({ initial, others, onSubmit, onCancel }: FormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<SourceFormErrors>({});
  const { error, runOnce, busy } = useAction('sources');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = parseSourceForm(values, others);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    await runOnce(() => onSubmit(parsed.value));
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      noValidate
      className="ka-card flex flex-col gap-3 p-4"
      aria-label={t('sources.formLabel')}
    >
      <SourceFields fields={FIELDS} values={values} errors={errors} onChange={setValues} />
      <div className="rounded-[var(--ka-radius-m)] border border-line-subtle">
        <Disclosure
          icon="sliders"
          title={t('sources.more')}
          summary={
            MORE_FIELDS.filter((f) => values[f.name] !== '')
              .map((f) =>
                t('sources.moreValue', {
                  field: t(`sources.fields.${f.name}`),
                  value: values[f.name],
                }),
              )
              .join(' · ') || t('sources.moreSummary')
          }
          openFor={MORE_FIELDS.some((f) => f.name in errors) && errors}
        >
          <SourceFields fields={MORE_FIELDS} values={values} errors={errors} onChange={setValues} />
        </Disclosure>
      </div>
      <ActionErrorNotice error={error} lead={t('sources.saveError')} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="ka-btn ka-btn--secondary">
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={busy} className="ka-btn ka-btn--primary">
          {t('common.save')}
        </button>
      </div>
    </form>
  );
}

/** Counts live notes that cite the source (shown before deleting it). */
async function countCiting(store: KarteiStore, sourceId: string) {
  const decks = await store.decks.list();
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  return notes.filter((n) => n.sources.some((ref) => ref.sourceId === sourceId)).length;
}

type Mode = { kind: 'idle' } | { kind: 'create' } | { kind: 'edit'; source: Source };

/** Source directory: create, edit and soft-delete the books and papers notes cite. */
export function SourcesPage() {
  const { t } = useTranslation();
  usePageTitle(t('sources.title'));
  const store = useStore();
  const sources = useLive((s) => s.sources.list(), [], { critical: true });
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [deleting, setDeleting] = useState<{ source: Source; notes: number } | null>(null);
  const [marking, setMarking] = useState<{ source: Source; cardIds: Id[] } | null>(null);
  const [marked, setMarked] = useState<number | null>(null);
  const [markFailed, setMarkFailed] = useState(false);
  const { error, run } = useAction('sources');

  const list = sources.status === 'ready' ? sources.value : [];

  async function askDelete(source: Source) {
    await run(async () => setDeleting({ source, notes: await countCiting(store, source.id) }));
  }

  /** After a new version: offer to mark the citing cards. The source is already saved. */
  async function askReview(source: Source) {
    try {
      const cardIds = await cardsCiting(store, source.id);
      if (cardIds.length > 0) setMarking({ source, cardIds });
    } catch (err) {
      logActionError('sources', err);
      setMarkFailed(true);
    }
  }

  async function confirmMark(cardIds: Id[]) {
    setMarking(null);
    const result = await setReviewNeeded(store, cardIds, true);
    if (result.error !== undefined) setMarkFailed(true);
    else setMarked(result.total - result.skipped);
  }

  async function confirmDelete(source: Source) {
    setDeleting(null);
    await run(() => store.sources.softDelete(source.id));
  }

  const editedId = mode.kind === 'edit' ? mode.source.id : undefined;
  const others = list.filter((s) => s.id !== editedId);

  return (
    <section className="flex flex-col gap-4">
      <HeaderBack to="/decks" label={t('common.back')} />
      <h2 className="text-2xl font-semibold">{t('sources.title')}</h2>
      <p className="text-secondary">{t('sources.intro')}</p>
      <ActionErrorNotice error={error} lead={t('sources.saveError')} />
      {markFailed && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('sources.review.failed')}
        </p>
      )}
      {marked !== null && (
        <p role="status" className="ka-notice">
          {t('sources.review.done', { count: marked })}
        </p>
      )}
      {mode.kind === 'idle' && (
        <div>
          <button
            type="button"
            onClick={() => setMode({ kind: 'create' })}
            className="ka-btn ka-btn--primary gap-2"
          >
            <Icon name="plus" size={18} />
            {t('sources.create')}
          </button>
        </div>
      )}
      {mode.kind === 'create' && (
        <SourceForm
          key="create"
          initial={EMPTY_SOURCE_FORM}
          others={others}
          onCancel={() => setMode({ kind: 'idle' })}
          onSubmit={async (value) => {
            await store.sources.create(value);
            setMode((m) => (m === mode ? { kind: 'idle' } : m));
          }}
        />
      )}
      {mode.kind === 'edit' && (
        <SourceForm
          key={mode.source.id}
          initial={formFromSource(mode.source)}
          others={others}
          onCancel={() => setMode({ kind: 'idle' })}
          onSubmit={async (value) => {
            const before = mode.source;
            setMarked(null);
            setMarkFailed(false);
            await store.sources.update(before.id, sourcePatch(value));
            setMode((m) => (m === mode ? { kind: 'idle' } : m));
            if (versionChanged(before.version, value.version)) {
              await askReview({ ...before, short: value.short });
            }
          }}
        />
      )}
      {sources.status === 'ready' && list.length === 0 && mode.kind === 'idle' && (
        <p>{t('sources.empty')}</p>
      )}
      {list.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('sources.listLabel')}>
          {list.map((s) => (
            <li key={s.id} className="ka-card flex items-center gap-3 p-3">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{s.short}</span>
                <span className="text-sm text-muted">
                  {[sourceTitle(s), s.year].filter((x) => x !== '' && x !== undefined).join(' · ')}
                </span>
                <Link to="/karten" search={{ q: reviewQuery(s.short) }} className="ka-link text-sm">
                  {t('sources.review.show', { short: s.short })}
                </Link>
              </span>
              <button
                type="button"
                onClick={() => setMode({ kind: 'edit', source: s })}
                aria-label={t('sources.edit', { short: s.short })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="edit" size={18} />
              </button>
              <button
                type="button"
                onClick={() => void askDelete(s)}
                aria-label={t('sources.delete', { short: s.short })}
                className="ka-btn ka-btn--secondary ka-btn--compact"
              >
                <Icon name="trash" size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {marking && (
        <Dialog role="alertdialog" labelledBy="source-review-title" className="max-w-none">
          <h3 id="source-review-title" className="text-lg font-semibold">
            {t('sources.review.title', {
              count: marking.cardIds.length,
              short: marking.source.short,
            })}
          </h3>
          <p>{t('sources.review.body')}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setMarking(null)}
              className="ka-btn ka-btn--secondary"
            >
              {t('sources.review.no')}
            </button>
            <button
              type="button"
              onClick={() => void confirmMark(marking.cardIds)}
              className="ka-btn ka-btn--primary"
            >
              {t('sources.review.yes')}
            </button>
          </div>
        </Dialog>
      )}
      {deleting && (
        <Dialog role="alertdialog" labelledBy="source-delete-title" className="max-w-none">
          <h3 id="source-delete-title" className="text-lg font-semibold">
            {t('sources.deleteTitle', { short: deleting.source.short })}
          </h3>
          <p>
            {deleting.notes > 0
              ? t('sources.deleteBodyUsed', { count: deleting.notes })
              : t('sources.deleteBody')}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setDeleting(null)}
              className="ka-btn ka-btn--secondary"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => void confirmDelete(deleting.source)}
              className="ka-btn ka-btn--danger"
            >
              {t('sources.deleteConfirm')}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
