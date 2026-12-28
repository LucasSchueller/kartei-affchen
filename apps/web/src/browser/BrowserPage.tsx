import { HeaderBack } from '../HeaderBack';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  buildDeckTree,
  descendantIds,
  isMarked,
  markNoteOf,
  type Card,
  type Deck,
  type Id,
  type Note,
  type Source,
  type UserSettings,
} from '@kartei/core';
import { studyDay, type DayOptions } from '@kartei/scheduler';
import {
  findSnippet,
  hasState,
  isDueToday,
  matchCard,
  parseQuery,
  searchText,
  STATES,
  type CardStateFilter,
  type Query,
} from '@kartei/search';
import { CardTypeLabel } from '../card-types/CardTypeLabel';
import { cardTypeRegistry } from '../card-types/registry';
import { searchTextsOf, summaryOf } from '../decks/DeckPage';
import { PageTitle } from '../PageTitle';
import { Disclosure } from '../settings/Disclosure';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { BulkActions, type Unit } from './BulkActions';
import { setMarked, type ActionResult } from './actions';
import { MarkButton } from './MarkButton';
import { MarkNote } from './MarkNote';
import { cached, deckPaths, summaries, texts } from './rows';
import { focusSearch } from './openSearch';
import type { BrowserSearch } from './search';
import { usePageTitle } from '../pageTitle';

export const PAGE_SIZE = 100;
const DEBOUNCE_MS = 200;

/** Worth naming in a row; the others follow from when the card is due, a mark has its flag. */
const SPECIAL = ['suspended', 'buried', 'leech', 'flagged'] as const;

interface Data {
  decks: Deck[];
  sources: Source[];
  user: UserSettings;
  notes: Note[];
  cards: Card[];
  now: string;
}

const SYNTAX = [
  'words',
  'phrase',
  'not',
  'tag',
  'tier',
  'type',
  'deck',
  'source',
  'due',
  'state',
] as const;

/** The text field keeps every keystroke; the URL (and with it the search) follows after a pause. */
function SearchField({ q, onChange }: { q: string; onChange: (q: string) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(q);
  const written = useRef(q);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    // the URL changed from outside (back button, link)
    if (q !== written.current) {
      written.current = q;
      setDraft(q);
    }
  }, [q]);
  useEffect(() => {
    if (draft === written.current) return;
    const id = window.setTimeout(() => {
      written.current = draft;
      change.current(draft);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [draft]);
  return (
    <input
      type="search"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      aria-label={t('browser.search')}
      placeholder={t('browser.searchAll')}
      className="ka-input"
    />
  );
}

interface Result {
  unit: Unit;
  outcome: ActionResult;
}

/** Card browser (Konzept 4.1): search, filters, multi-selection and bulk actions. */
export function BrowserPage() {
  const { t, i18n } = useTranslation();
  usePageTitle(t('browser.title'));
  const store = useStore();
  const params = useSearch({ from: '/karten' });
  const navigate = useNavigate({ from: '/karten' });
  const [selected, setSelected] = useState<ReadonlySet<Id>>(new Set());
  /** Check boxes and bulk actions only show up on request. */
  const [picking, setPicking] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const last = useRef<Data | null>(null);

  // While an action writes item by item, the list is not re-read after every write.
  const live = useLive(
    async (s): Promise<Data> => {
      if (busy && last.current) return last.current;
      const decks = await s.decks.list();
      const sources = await s.sources.list();
      const user = await s.settings.getUser();
      const notes = await s.notes.listByDecks(decks.map((d) => d.id));
      const cards = await s.cards.listByNotes(notes.map((n) => n.id));
      last.current = { decks, sources, user, notes, cards, now: new Date().toISOString() };
      return last.current;
    },
    [busy],
  );
  const data = live.status === 'ready' ? live.value : undefined;

  function setParams(patch: Partial<Record<keyof BrowserSearch, string>>) {
    setLimit(PAGE_SIZE);
    void navigate({
      replace: true,
      search: (prev) => {
        const next: Record<string, string> = { ...prev, ...patch };
        for (const key of Object.keys(next)) if (!next[key]) delete next[key];
        return next;
      },
    });
  }

  const view = useMemo(() => {
    if (!data) return undefined;
    const day: DayOptions = {
      timezone: data.user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      dayStartHour: data.user.dayStartHour,
    };
    const paths = deckPaths(data.decks);
    const order = new Map(paths.map((d, i) => [d.id, i]));
    const notes = new Map(data.notes.map((n) => [n.id, n]));
    const perNote = new Map<Id, Card[]>();
    for (const card of data.cards) {
      const list = perNote.get(card.noteId);
      if (list) list.push(card);
      else perNote.set(card.noteId, [card]);
    }
    for (const list of perNote.values()) list.sort((a, b) => a.ordinal - b.ordinal);
    const rows = data.cards
      .flatMap((card) => {
        const note = notes.get(card.noteId);
        return note ? [{ card, note }] : [];
      })
      .sort(
        (a, b) =>
          (order.get(a.note.deckId) ?? 0) - (order.get(b.note.deckId) ?? 0) ||
          (a.card.position < b.card.position ? -1 : a.card.position > b.card.position ? 1 : 0),
      );
    return {
      day,
      paths,
      pathOf: new Map(paths.map((d) => [d.id, d.path])),
      perNote,
      rows,
      ctx: {
        now: data.now,
        day,
        decks: new Map(data.decks.map((d) => [d.id, d])),
        sources: new Map(data.sources.map((s) => [s.id, s])),
      },
    };
  }, [data]);

  const query = useMemo(() => parseQuery(params.q ?? ''), [params.q]);

  const matches = useMemo(() => {
    if (!view || !data) return [];
    const filters: Query['terms'] = [];
    if (params.ebene) filters.push({ negated: false, kind: 'tier', value: params.ebene });
    if (params.typ) filters.push({ negated: false, kind: 'type', value: params.typ });
    if (params.status === 'due') filters.push({ negated: false, kind: 'due' });
    else if ((STATES as readonly string[]).includes(params.status ?? '')) {
      filters.push({ negated: false, kind: 'state', value: params.status as CardStateFilter });
    }
    const all: Query = { terms: [...filters, ...query.terms], problems: [] };
    const inDeck = params.stapel
      ? new Set(descendantIds(buildDeckTree(data.decks), params.stapel))
      : null;
    const needsText = all.terms.some((term) => term.kind === 'text');
    return view.rows.filter(
      ({ card, note }) =>
        (!inDeck || inDeck.has(note.deckId)) &&
        matchCard(
          all,
          {
            card,
            note,
            text: needsText ? cached(texts, note, (n) => searchText(n, searchTextsOf(n))) : '',
          },
          view.ctx,
        ),
    );
  }, [view, data, query, params.stapel, params.typ, params.ebene, params.status]);

  // Actions only ever touch selected cards that are part of the current result.
  const chosen = useMemo(
    () => matches.filter((row) => selected.has(row.card.id)).map((row) => row.card),
    [matches, selected],
  );
  const noteCardCount = [...new Set(chosen.map((c) => c.noteId))].reduce(
    (sum, id) => sum + (view?.perNote.get(id)?.length ?? 0),
    0,
  );

  async function run(unit: Unit, action: () => Promise<ActionResult>) {
    setResult(null);
    setBusy(true);
    try {
      setResult({ unit, outcome: await action() });
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: Id, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function dueLabel(card: Card): string {
    if (!view) return '';
    if (isDueToday(card, view.ctx.now, view.day)) return t('browser.due.today');
    const day = studyDay(card.schedule.due, view.day);
    const date = new Intl.DateTimeFormat(i18n.language, { timeZone: 'UTC' }).format(
      new Date(`${day}T00:00:00Z`),
    );
    return t('browser.due.on', { date });
  }

  const scope = params.stapel ? view?.pathOf.get(params.stapel) : undefined;
  const statusOptions = ['due', ...STATES];
  const typeLabel = params.typ && cardTypeRegistry.get(params.typ)?.labelKey;
  const filterSummary = [
    ...(typeLabel ? [t(typeLabel)] : []),
    ...(params.ebene ? [t(`note.tier_${params.ebene}`)] : []),
    ...(params.status && statusOptions.includes(params.status)
      ? [t(`browser.state.${params.status}`)]
      : []),
  ];

  return (
    <section className="flex flex-col gap-6">
      {params.stapel ? (
        <HeaderBack
          to="/decks/$deckId"
          params={{ deckId: params.stapel }}
          label={t('note.backToDeck')}
        />
      ) : (
        <HeaderBack to="/decks" label={t('common.back')} />
      )}
      <PageTitle title={t('browser.open')} />
      <div className="flex flex-col gap-3">
        <SearchField q={params.q ?? ''} onChange={(q) => setParams({ q })} />
        {scope && (
          <div className="flex flex-wrap items-center gap-x-3" data-testid="browser-scope">
            <span className="text-secondary">{t('browser.scope.only', { deck: scope })}</span>
            <button
              type="button"
              onClick={() => {
                setParams({ stapel: '' });
                focusSearch();
              }}
              className="ka-link ka-btn-text"
            >
              {t('browser.scope.all')}
            </button>
          </div>
        )}
        {query.problems.length > 0 && (
          <ul role="status" className="ka-notice ka-notice--warning">
            {query.problems.map((p, i) => (
              <li key={i}>{t(`browser.problem.${p.reason}`, { token: p.token })}</li>
            ))}
          </ul>
        )}
        <div className="ka-card">
          <Disclosure
            icon="sliders"
            title={t('browser.filter.title')}
            summary={filterSummary.join(' · ') || t('browser.filter.none')}
          >
            <div className="flex flex-col gap-4 pb-2">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex min-w-0 flex-col gap-1">
                  {t('browser.filter.deck')}
                  <select
                    value={params.stapel ?? ''}
                    onChange={(e) => setParams({ stapel: e.target.value })}
                    className="ka-input"
                  >
                    <option value="">{t('browser.filter.all')}</option>
                    {view?.paths.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.path}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  {t('browser.filter.type')}
                  <select
                    value={params.typ ?? ''}
                    onChange={(e) => setParams({ typ: e.target.value })}
                    className="ka-input"
                  >
                    <option value="">{t('browser.filter.all')}</option>
                    {cardTypeRegistry.list().map((def) => (
                      <option key={def.id} value={def.id}>
                        {t(def.labelKey)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  {t('browser.filter.tier')}
                  <select
                    value={params.ebene ?? ''}
                    onChange={(e) => setParams({ ebene: e.target.value })}
                    className="ka-input"
                  >
                    <option value="">{t('browser.filter.all')}</option>
                    <option value="kern">{t('note.tierKern')}</option>
                    <option value="vertiefung">{t('note.tierVertiefung')}</option>
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1">
                  {t('browser.filter.status')}
                  <select
                    value={params.status ?? ''}
                    onChange={(e) => setParams({ status: e.target.value })}
                    className="ka-input"
                  >
                    <option value="">{t('browser.filter.all')}</option>
                    {statusOptions.map((state) => (
                      <option key={state} value={state}>
                        {t(`browser.state.${state}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <details>
                <summary className="cursor-pointer text-secondary">
                  {t('browser.syntax.title')}
                </summary>
                <ul className="mt-2 flex flex-col gap-1 text-sm text-secondary">
                  {SYNTAX.map((key) => (
                    <li key={key}>{t(`browser.syntax.${key}`)}</li>
                  ))}
                </ul>
              </details>
            </div>
          </Disclosure>
        </div>
      </div>
      {live.status === 'loading' && <p role="status">{t('store.loading')}</p>}
      {live.status === 'error' && (
        <p role="alert" className="ka-notice ka-notice--error text-danger">
          {t('browser.loadError')}
        </p>
      )}
      {view && (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p role="status" data-testid="browser-count" className="font-medium">
              {t('browser.count', { count: matches.length })}
              {chosen.length > 0 && ` · ${t('browser.selected', { count: chosen.length })}`}
            </p>
            {!picking && matches.length !== 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPicking(true)}
                className="ka-link ka-btn-text ml-auto"
              >
                {t('browser.pick')}
              </button>
            )}
            {picking && matches.length !== 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelected(new Set(matches.map((row) => row.card.id)))}
                className="ka-link ka-btn-text"
              >
                {t('browser.selectAll', { count: matches.length })}
              </button>
            )}
            {picking && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSelected(new Set());
                  setPicking(false);
                }}
                className="ka-link ka-btn-text"
              >
                {t('browser.pickDone')}
              </button>
            )}
          </div>
          {busy && <p role="status">{t('browser.busy')}</p>}
          {result && result.outcome.error !== undefined && (
            <p role="alert" className="ka-notice ka-notice--error text-danger">
              {t(`browser.result.failed_${result.unit}`, {
                done: result.outcome.done,
                total: result.outcome.total,
              })}
            </p>
          )}
          {result && result.outcome.error === undefined && (
            <p role="status" className="ka-notice">
              {t(`browser.result.${result.unit}`, { count: result.outcome.done })}
            </p>
          )}
          {result && result.outcome.skipped > 0 && (
            <p role="alert" className="ka-notice ka-notice--warning">
              {t(`browser.result.skipped_${result.unit}`, { count: result.outcome.skipped })}
            </p>
          )}
          {chosen.length > 0 && (
            <BulkActions
              store={store}
              selected={chosen}
              noteCardCount={noteCardCount}
              decks={view.paths}
              day={view.day}
              busy={busy}
              run={run}
            />
          )}
          {matches.length === 0 && <p>{t('browser.empty')}</p>}
          <ul data-testid="browser-list" className="ka-card ka-list">
            {matches.slice(0, limit).map(({ card, note }) => {
              const summary = cached(summaries, note, (n) => summaryOf(n) || t('note.noSummary'));
              const siblings = view.perNote.get(note.id) ?? [];
              const name =
                siblings.length > 1
                  ? t('browser.cardOfNote', {
                      summary,
                      index: siblings.findIndex((c) => c.id === card.id) + 1,
                    })
                  : summary;
              const found = findSnippet(query, note, summary, searchTextsOf(note));
              return (
                <li key={card.id} className="ka-open-row ka-line px-4">
                  {picking && (
                    <input
                      type="checkbox"
                      className="relative z-1 size-5"
                      checked={selected.has(card.id)}
                      disabled={busy}
                      onChange={(e) => toggle(card.id, e.target.checked)}
                      aria-label={t('browser.select', { name })}
                    />
                  )}
                  <CardTypeLabel typeId={note.type} iconOnly />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link
                      to="/decks/$deckId/ansehen"
                      params={{ deckId: note.deckId }}
                      search={{ karte: card.id, nur: 'stapel', liste: params }}
                      data-nav-item=""
                      className="ka-open-row__link line-clamp-2 font-medium"
                    >
                      {name}
                    </Link>
                    {found && (
                      <span data-testid="browser-found" className="line-clamp-2 text-sm">
                        {found.before}
                        <mark className="rounded bg-primary-soft font-medium text-inherit">
                          {found.match}
                        </mark>
                        {found.after}
                      </span>
                    )}
                    <span className="text-sm text-muted">
                      {[
                        view.ctx.decks.get(note.deckId)?.name,
                        ...(card.schedule.state === 0 ? [] : [dueLabel(card)]),
                        ...SPECIAL.filter((state) => hasState(card, state, view.ctx.now)).map(
                          (state) => t(`browser.state.${state}`),
                        ),
                      ].join(' · ')}
                    </span>
                    {isMarked(card) && (
                      <div className="relative z-1 self-start">
                        <MarkNote cardId={card.id} note={markNoteOf(card)} showText />
                      </div>
                    )}
                  </div>
                  <MarkButton
                    marked={isMarked(card)}
                    name={name}
                    disabled={busy}
                    onToggle={(marked) =>
                      void run('cards', () => setMarked(store, [card.id], marked))
                    }
                  />
                </li>
              );
            })}
          </ul>
          {limit < matches.length && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE_SIZE)}
              className="ka-btn ka-btn--secondary self-center"
            >
              {t('browser.more', { count: matches.length - limit })}
            </button>
          )}
        </>
      )}
    </section>
  );
}
