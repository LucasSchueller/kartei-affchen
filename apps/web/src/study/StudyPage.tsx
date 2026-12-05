import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import type { PresetSettings } from '@kartei/core';
import type { Grade } from '@kartei/scheduler';
import { ErrorPanel } from '../errors/ErrorPanel';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { cardFaces } from './cardFaces';
import { formatInterval } from './interval';
import { createStudyStore, type StudyEntry } from './studyStore';

/** Grades offered per rating scheme; `confidence5` follows in M2 and falls back to four. */
export function gradesFor(scheme: PresetSettings['ratingScheme']): readonly Grade[] {
  return scheme === 'binary' ? [1, 3] : [1, 2, 3, 4];
}

const GRADE_LABEL: Record<Grade, string> = {
  1: 'study.again',
  2: 'study.hard',
  3: 'study.good',
  4: 'study.easy',
};

function Markdown({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}

function CardView({ entry, revealed }: { entry: StudyEntry; revealed: boolean }) {
  const { t } = useTranslation();
  const faces = cardFaces(entry.note, entry.card);
  if (!faces) {
    return <p role="alert">{t('study.unsupported')}</p>;
  }
  return (
    <div className="flex flex-col gap-3" data-testid="study-card">
      <section aria-label={t('study.front')}>
        <Markdown source={faces.front} />
      </section>
      {revealed && (
        <section
          aria-label={t('study.back')}
          className="border-t border-stone-300 pt-3"
          data-testid="study-back"
        >
          <Markdown source={faces.back} />
        </section>
      )}
    </div>
  );
}

function WaitingNotice({ nextDue }: { nextDue: number }) {
  const { t } = useTranslation();
  const interval = formatInterval(nextDue - Date.now());
  return (
    <p role="status" className="rounded border border-stone-200 p-4">
      {t('study.nextCard', {
        interval: t(`study.interval.${interval.unit}`, { count: interval.count }),
      })}
    </p>
  );
}

export function StudyPage() {
  const { t } = useTranslation();
  const { deckId } = useParams({ from: '/study/$deckId' });
  const store = useStore();
  const deck = useLive((s) => s.decks.get(deckId), [deckId]);
  // One session per mounted page; a new deck starts a new session.
  const session = useMemo(() => createStudyStore({ store, rootId: deckId }), [store, deckId]);
  useEffect(() => {
    void session.start();
  }, [session]);
  const state = useSyncExternalStore(
    (listener) => session.subscribe(listener),
    () => session.getState(),
  );

  const nextDue = state.status === 'waiting' ? state.nextDue : null;
  useEffect(() => {
    if (nextDue === null) return;
    // Wake up when the learning step ends (capped so a long timer cannot overflow).
    const wait = Math.min(Math.max(0, nextDue - Date.now()) + 50, 2_000_000_000);
    const id = window.setTimeout(() => session.tick(), wait);
    return () => window.clearTimeout(id);
  }, [session, nextDue]);

  const entry = state.status === 'active' ? state.entries[state.index] : undefined;
  const scheme = entry?.settings.ratingScheme;
  const grades = useMemo(() => (scheme ? gradesFor(scheme) : []), [scheme]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Enter') {
        // A focused button handles its own activation.
        if (target instanceof HTMLElement && target.tagName === 'BUTTON') return;
        e.preventDefault();
        session.reveal();
        return;
      }
      // Reads the live state, not a render snapshot: effects may lag behind fast key presses.
      const live = session.getState();
      if (live.status !== 'active' || !live.revealed) return;
      const current = live.entries[live.index];
      const grade = current
        ? gradesFor(current.settings.ratingScheme)[Number(e.key) - 1]
        : undefined;
      if (grade !== undefined) void session.rate(grade);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);

  const deckValue = deck.status === 'ready' ? deck.value : undefined;
  const color = entry?.deck.color ?? deckValue?.color ?? '#d6d3d1';

  return (
    <section className="flex flex-col gap-4">
      <Link to="/decks" className="text-amber-800 underline">
        {t('common.back')}
      </Link>
      {deck.status === 'ready' && !deckValue && <p>{t('deck.notFound')}</p>}
      {deckValue && (
        <h2
          className="rounded border-b-4 pb-1 text-2xl font-semibold"
          style={{ borderBottomColor: color }}
        >
          {t('study.title', { name: deckValue.name })}
        </h2>
      )}
      {state.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {state.status === 'error' && <ErrorPanel error={state.error} lead={t('study.error')} />}
      {state.status === 'done' && (
        <div role="status" className="flex flex-col gap-2 rounded border border-stone-200 p-4">
          <h3 className="text-xl font-semibold">{t('study.doneTitle')}</h3>
          <p>
            {state.reviewed === 0
              ? t('study.nothingDue')
              : t('study.doneBody', { count: state.reviewed })}
          </p>
        </div>
      )}
      {state.status === 'waiting' && state.nextDue !== null && (
        <WaitingNotice nextDue={state.nextDue} />
      )}
      {state.status === 'active' && entry && (
        <div
          className="flex flex-col gap-4 rounded border border-l-8 border-stone-200 bg-white p-4"
          style={{ borderLeftColor: color }}
        >
          <p className="text-sm text-stone-600">
            {t('study.remaining', { count: state.entries.length - state.index })}
          </p>
          <CardView entry={entry} revealed={state.revealed} />
          {state.saveFailed && (
            <ErrorPanel
              error={state.saveError}
              lead={t('study.saveFailed')}
              onRetry={() => {
                const grade = state.saveGrade;
                if (grade !== undefined) void session.rate(grade);
              }}
            />
          )}
          {!state.revealed ? (
            <button
              type="button"
              onClick={() => {
                session.reveal();
              }}
              className="rounded bg-amber-700 px-3 py-2 text-white hover:bg-amber-800"
            >
              {t('study.reveal')}
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              {grades.map((grade, i) => {
                const preview = state.previews?.[grade];
                const interval = preview
                  ? formatInterval(Date.parse(preview.due) - Date.now())
                  : undefined;
                return (
                  <button
                    key={grade}
                    type="button"
                    onClick={() => void session.rate(grade)}
                    className="flex min-w-24 flex-1 flex-col items-center rounded border border-stone-400 px-3 py-2 hover:bg-stone-100"
                  >
                    <span className="font-medium">{t(GRADE_LABEL[grade])}</span>
                    <span className="text-sm text-stone-600">
                      {interval
                        ? t(`study.interval.${interval.unit}`, { count: interval.count })
                        : ''}
                    </span>
                    <kbd className="text-xs text-stone-500">{i + 1}</kbd>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
