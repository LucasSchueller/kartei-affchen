import { PageTitle } from '../PageTitle';
import { HeaderBack } from '../HeaderBack';
import { useMemo, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { noteKey } from '@kartei/links';
import { useLive } from '../store/useLive';
import { connectionRows, graphView, loadGraphData, type ViewNode } from './graphData';
import { GraphPicture } from './GraphPicture';
import { NotePreview } from './NotePreview';
import { usePageTitle } from '../pageTitle';

function Node({ node, onOpen }: { node: ViewNode; onOpen: (noteId: string) => void }) {
  const { t } = useTranslation();
  if (node.type !== 'note') {
    return <span className="font-medium">{node.label}</span>;
  }
  return (
    <button
      type="button"
      aria-label={t('links.openPreview', { title: node.label })}
      onClick={() => onOpen(node.ref)}
      className="ka-link min-h-[44px] text-left font-medium"
    >
      {node.label}
    </button>
  );
}

/** Network view of the links (concept 4.6): picture plus the same connections as a list. */
export function GraphPage() {
  const { t } = useTranslation();
  usePageTitle(t('links.graph.title'));
  const { notiz } = useSearch({ from: '/verknuepfungen' });
  const live = useLive(loadGraphData, []);
  const data = live.status === 'ready' ? live.value : undefined;
  const [deckId, setDeckId] = useState('');
  const [preview, setPreview] = useState('');
  const view = useMemo(
    () =>
      data && graphView(data, t, { deckId: deckId || undefined, focusNoteId: notiz || undefined }),
    [data, t, deckId, notiz],
  );
  const rows = useMemo(() => (view && data ? connectionRows(view, data, t) : []), [view, data, t]);
  return (
    <section className="flex flex-col gap-4">
      <HeaderBack to="/decks" label={t('common.back')} />
      <PageTitle title={t('links.graph.title')} />
      <p className="text-secondary">
        {notiz ? t('links.graph.focusIntro') : t('links.graph.intro')}
      </p>
      {notiz && (
        <Link to="/verknuepfungen" search={{}} className="ka-link">
          {t('links.graph.showAll')}
        </Link>
      )}
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {live.status === 'error' && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('links.graph.error')}
        </p>
      )}
      {data && (
        <label className="flex flex-col gap-1">
          {t('links.graph.deck')}
          <select value={deckId} onChange={(e) => setDeckId(e.target.value)} className="ka-input">
            <option value="">{t('links.graph.allDecks')}</option>
            {data.decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {view && view.nodes.length === 0 && <p>{t('links.graph.empty')}</p>}
      {view && view.hidden !== 0 && (
        <p role="status" className="ka-notice">
          {t('links.graph.limited', { shown: view.nodes.length, count: view.hidden })}
        </p>
      )}
      {view && view.nodes.length !== 0 && (
        <>
          <p className="text-sm text-muted">{t('links.graph.legend')}</p>
          <GraphPicture
            view={view}
            focusKey={notiz ? noteKey(notiz) : undefined}
            onOpen={setPreview}
          />
          <h3 className="text-lg font-semibold">{t('links.graph.list')}</h3>
          <ul className="ka-card ka-list" aria-label={t('links.graph.list')}>
            {rows.map(({ edge, from, to, kind }) => (
              <li key={edge.id} className="flex flex-col items-start px-4 py-3">
                <Node node={from} onOpen={setPreview} />
                <span className="text-sm text-muted">{kind}</span>
                <Node node={to} onOpen={setPreview} />
              </li>
            ))}
          </ul>
        </>
      )}
      {preview && <NotePreview noteId={preview} onClose={() => setPreview('')} />}
    </section>
  );
}
