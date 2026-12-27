import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { ErrorPanel } from '../errors/ErrorPanel';
import { logActionError } from '../errors/logAction';
import { useReportStudyRunning } from '../offline/studyGate';
import { usePageTitle } from '../pageTitle';
import { useStore } from '../store/StoreProvider';
import { CardViewer } from './CardViewer';
import { noteList } from './noteList';
import { indexOfCard, loadDeckCards, type DeckCards } from './viewCards';

type Loaded =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; data: DeckCards | null };

/** One card of a deck as it looks while studying, with the way to its neighbours. */
export function CardViewPage() {
  const { t } = useTranslation();
  const store = useStore();
  const navigate = useNavigate();
  const { deckId } = useParams({ from: '/decks/$deckId/ansehen' });
  const { karte, nur, liste } = useSearch({ from: '/decks/$deckId/ansehen' });
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState({ status: 'loading' } as Loaded);
  useReportStudyRunning(true);

  useEffect(() => {
    let cancelled = false;
    setLoaded({ status: 'loading' });
    loadDeckCards(store, deckId, nur !== 'stapel').then(
      (data) => {
        if (!cancelled) setLoaded({ status: 'ready', data });
      },
      (error: unknown) => {
        logActionError('decks', error);
        if (!cancelled) setLoaded({ status: 'error', error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store, deckId, nur, attempt]);

  // Same calm surroundings as while studying: the app header is hidden by CSS.
  useEffect(() => {
    document.documentElement.dataset['focus'] = 'study';
    return () => {
      delete document.documentElement.dataset['focus'];
    };
  }, []);

  const data = loaded.status === 'ready' ? loaded.data : null;
  const entries = data?.entries ?? [];
  const index = indexOfCard(entries, karte);
  const entry = entries[index];
  usePageTitle(data ? t('cardView.title', { name: data.deck.name }) : undefined);

  // Opened from the card browser, the way back leads to the same hits.
  const back = liste
    ? { to: '/karten' as const, search: liste }
    : { to: '/decks/$deckId' as const, params: { deckId } };
  const backText = t(liste ? 'note.backToBrowser' : 'note.backToDeck');

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Link {...back} aria-label={backText} className="ka-btn ka-btn--glass ka-btn--icon">
          <Icon name="left" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-lg font-semibold">{data?.deck.name}</h2>
          {entry && (
            <p className="text-sm text-muted" data-testid="card-view-position">
              {t('study.progress', { position: index + 1, total: entries.length })}
            </p>
          )}
        </div>
        {entry && (
          <Link
            to="/notes/$noteId"
            params={{ noteId: entry.note.id }}
            search={{
              stapel: deckId,
              karte: entry.card.id,
              ...(nur ? { nur } : {}),
              ...(liste ? { liste } : {}),
            }}
            className="ka-btn ka-btn--glass"
          >
            <Icon name="edit" size={16} />
            {t('note.edit')}
          </Link>
        )}
      </div>
      {loaded.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {loaded.status === 'error' && (
        <ErrorPanel error={loaded.error} onRetry={() => setAttempt((n) => n + 1)} />
      )}
      {loaded.status === 'ready' && !data && <p>{t('deck.notFound')}</p>}
      {data && !entry && <p>{t('note.empty')}</p>}
      {entry && (
        <>
          <p className="flex items-center gap-2 text-sm text-muted">
            <Icon name="eye" size={16} className="flex-none" />
            {t('cardView.hint')}
          </p>
          <CardViewer
            entries={entries}
            index={index}
            onIndex={(next) =>
              void navigate({
                to: '/decks/$deckId/ansehen',
                params: { deckId },
                search: {
                  karte: entries[next]!.card.id,
                  ...(nur ? { nur } : {}),
                  ...(liste ? { liste } : {}),
                },
                // Browsing is one step in the history: "back" leads to the deck.
                replace: true,
              })
            }
            dock
            actions={(shown) =>
              // Suspended cards and archived decks are left out of every session.
              shown.card.suspended || data?.archived ? null : (
                <Link
                  to="/study/$deckId"
                  params={{ deckId }}
                  search={{ list: noteList(shown.note.id) }}
                  className="ka-btn ka-btn--glass ka-btn--compact"
                >
                  <Icon name="play" size={16} />
                  {t('note.study')}
                </Link>
              )
            }
            end={
              <Link {...back} className="ka-btn ka-btn--primary ka-btn--l">
                {backText}
              </Link>
            }
          />
        </>
      )}
    </section>
  );
}
