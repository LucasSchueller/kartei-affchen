import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { isTyping } from '../a11y/keys';
import { renderMarkdown } from '@kartei/content';
import { collectMediaIds } from '@kartei/card-types';
import type { StudyEntry } from '@kartei/session';
import { Icon, Progress } from '@kartei/ui';
import { TextFacesReview } from '../card-types/TextFacesReview';
import { ErrorPanel } from '../errors/ErrorPanel';
import { logActionError } from '../errors/logAction';
import { useMediaUrls } from '../media/urls';
import { useReportStudyRunning } from '../offline/studyGate';
import { useStore } from '../store/StoreProvider';
import { Mascot } from '../theme/mascot';
import { loadPairCards, pairStep, PAIR_START, swapRoles } from './pair';
import { resolveCard } from './resolveCard';
import { usePageTitle } from '../pageTitle';

const SWAP_CHOICES = [0, 3, 5, 10];

/** Question and solution at once: the one holding the device may see both. */
function PairCard({ entry }: { entry: StudyEntry }) {
  const { t } = useTranslation();
  const resolved = useMemo(() => resolveCard(entry), [entry]);
  const ids = useMemo(
    () => (resolved.kind === 'ok' ? collectMediaIds(resolved.def, resolved.fields) : []),
    [resolved],
  );
  const { resolve } = useMediaUrls(ids);
  const faces = useMemo(() => {
    if (resolved.kind !== 'ok' || resolved.view?.solutionNeedsReview) return undefined;
    try {
      return resolved.faces ?? resolved.def.faces(resolved.fields, resolved.ref);
    } catch (err) {
      logActionError('study', err);
      return undefined;
    }
  }, [resolved]);
  const extra = entry.note.extra?.trim() ?? '';
  const Review = resolved.kind === 'ok' ? resolved.view?.Review : undefined;
  return (
    <div className="ka-glass flex flex-col gap-4 px-6 py-8" data-testid="pair-card">
      {faces ? (
        <TextFacesReview faces={faces} revealed resolveMedia={resolve} />
      ) : resolved.kind === 'ok' && Review ? (
        <Review
          fields={resolved.fields}
          card={resolved.ref}
          mode="offSchedule"
          revealed
          revealSignal={0}
          onReveal={() => undefined}
          previousFailedSubItems={[]}
          resolveMedia={resolve}
        />
      ) : (
        <p role="alert">{t('study.unsupported')}</p>
      )}
      {extra !== '' && (
        // renderMarkdown sanitizes its output, so injecting it is safe here.
        <div
          className="markdown text-sm text-muted"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(extra, { resolveMedia: resolve }) }}
        />
      )}
    </div>
  );
}

function Quiz({ entries, onAgain }: { entries: readonly StudyEntry[]; onAgain: () => void }) {
  const { t } = useTranslation();
  const [progress, setProgress] = useState(PAIR_START);
  const [every, setEvery] = useState(5);
  const total = entries.length;
  const entry = entries[progress.index];
  const step = useCallback(
    (known: boolean | null) => setProgress((p) => (p.index < total ? pairStep(p, known) : p)),
    [total],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (isTyping(target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key === '1') step(false);
      else if (e.key === '2') step(true);
      else if (e.key === 'ArrowRight') step(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  if (!entry) {
    return (
      <div
        role="status"
        className="ka-glass flex flex-col items-center gap-2 px-5 py-6 text-center"
      >
        <Mascot mood="celebrate" size={140} label={t('aeffchen.celebrate')} />
        <h3 className="text-2xl font-semibold">{t('pair.doneTitle')}</h3>
        <p data-testid="pair-result">
          {t('pair.result', {
            known: progress.known,
            unknown: progress.unknown,
            skipped: total - progress.known - progress.unknown,
          })}
        </p>
        <p className="text-sm text-muted">{t('pair.notSaved')}</p>
        <button type="button" onClick={onAgain} className="ka-btn ka-btn--primary">
          {t('pair.again')}
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="ka-notice">{t('pair.intro')}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium" data-testid="pair-progress">
          {t('study.progress', { position: progress.index + 1, total })}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <span>{t('pair.swapEvery')}</span>
          <select
            value={every}
            onChange={(e) => setEvery(Number(e.target.value))}
            className="ka-input"
          >
            {SWAP_CHOICES.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t('pair.swapNever') : t('pair.swapCards', { count: n })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Progress label={t('study.progressLabel')} done={progress.index} total={total} />
      {swapRoles(progress.index, every) && (
        <p role="status" className="ka-notice ka-notice--warning">
          {t('pair.swap')}
        </p>
      )}
      <PairCard key={entry.card.id} entry={entry} />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => step(false)}
          className="ka-btn ka-btn--secondary ka-btn--l"
        >
          {t('pair.unknown')}
          <kbd aria-hidden="true" className="ka-key">
            {'1'}
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => step(true)}
          className="ka-btn ka-btn--primary ka-btn--l"
        >
          {t('pair.known')}
          <kbd aria-hidden="true" className="ka-key">
            {'2'}
          </kbd>
        </button>
      </div>
      <button type="button" onClick={() => step(null)} className="ka-btn ka-btn--glass">
        {t('pair.next')}
        <kbd aria-hidden="true" className="ka-key">
          {'→'}
        </kbd>
      </button>
    </div>
  );
}

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; data: Awaited<ReturnType<typeof loadPairCards>>; round: number };

/** Two people, one device: one asks, the other answers out loud. Writes nothing. */
export function PairPage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/zu-zweit/$deckId' });
  const store = useStore();
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState({ status: 'loading' } as Loaded);
  useReportStudyRunning(true);

  useEffect(() => {
    let cancelled = false;
    setLoaded({ status: 'loading' });
    loadPairCards(store, deckId, Math.floor(Math.random() * 0x100000000)).then(
      (data) => {
        if (!cancelled) setLoaded({ status: 'ready', data, round });
      },
      (error: unknown) => {
        logActionError('study', error);
        if (!cancelled) setLoaded({ status: 'error', error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store, deckId, round]);

  const data = loaded.status === 'ready' ? loaded.data : null;
  usePageTitle(data ? t('pair.title', { name: data.deckName }) : t('pair.menu'));
  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          to="/study/$deckId"
          params={{ deckId }}
          aria-label={t('pair.back')}
          className="ka-btn ka-btn--glass ka-btn--icon"
        >
          <Icon name="left" />
        </Link>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">
          {data ? t('pair.title', { name: data.deckName }) : t('pair.menu')}
        </h2>
      </div>
      {loaded.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {loaded.status === 'error' && (
        <ErrorPanel error={loaded.error} onRetry={() => setRound((r) => r + 1)} />
      )}
      {loaded.status === 'ready' && !data && <p>{t('deck.notFound')}</p>}
      {loaded.status === 'ready' && data && data.entries.length === 0 && <p>{t('pair.empty')}</p>}
      {loaded.status === 'ready' && data && data.entries.length !== 0 && (
        <Quiz key={loaded.round} entries={data.entries} onAgain={() => setRound((r) => r + 1)} />
      )}
    </section>
  );
}
