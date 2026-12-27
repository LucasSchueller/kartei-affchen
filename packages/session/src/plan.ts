import {
  DEFAULT_SETTINGS,
  archivedDeckIds,
  buildDeckTree,
  compareByPosition,
  effectiveParents,
  resolveAllSettings,
  shownDeckIds,
  type Card,
  type Deck,
  type DeckTreeNode,
  type Id,
  type IsoDateTime,
  type KarteiStore,
  KarteiError,
  type Note,
  type Preset,
  type PresetSettings,
  type ReviewLog,
  type SessionFilter,
  type Tier,
  type UserSettings,
} from '@kartei/core';
import {
  countToday,
  effectiveLogs,
  isDue,
  mayTake,
  remainingLimits,
  studyDay,
  studyDayStart,
  type DayCount,
  type DayOptions,
} from '@kartei/scheduler';
import { arrangeCards, type CardGroup } from './order.js';
import type { SessionConfig, SessionPlan } from './types.js';

/** Everything the planner needs, loaded once (pure input for the functions below). */
export interface StudyContext {
  decks: Deck[];
  presets: Preset[];
  notes: Note[];
  cards: Card[];
  /** Logs of the current study day (or later). */
  logsToday: ReviewLog[];
  /** Logs of the last `mistakesDays` study days (for `mistakesScope: 'days'`); empty if not requested. */
  logsRecent: ReviewLog[];
  /** Cards that failed in the last finished or aborted session of the root deck; null = none stored. */
  lastRunFailed: readonly Id[] | null;
  /** Window (study days) the loader used for `logsRecent`; overrides `config.mistakesDays`. */
  mistakesDays?: number;
  user: UserSettings;
  now: IsoDateTime;
  timezone: string;
}

export interface Queue {
  learning: Card[];
  review: Card[];
  new: Card[];
}

export function dayOptionsOf(c: Pick<StudyContext, 'user' | 'timezone'>): DayOptions {
  return { timezone: c.user.timezone ?? c.timezone, dayStartHour: c.user.dayStartHour };
}

/** The study day `n` days before `day` ('YYYY-MM-DD'). */
function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/**
 * Reads all data needed for planning. Works offline (local store only). Runs inside `live`
 * queries: keep it a plain await chain over store calls (docs/brain/wissen/dexie.md).
 * `o.rootDeckId` loads the failed cards of the last run, `o.mistakesDays` the recent logs
 * (pass `config.mistakesDays`; the value also overrides the window used by `selectCards`).
 */
export async function loadStudyContext(
  store: KarteiStore,
  now: Date,
  o: { rootDeckId?: Id; mistakesDays?: number } = {},
): Promise<StudyContext> {
  const [decks, presets, user] = await Promise.all([
    store.decks.list(),
    store.presets.list(),
    store.settings.getUser(),
  ]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nowIso = now.toISOString();
  const opts = { timezone: user.timezone ?? timezone, dayStartHour: user.dayStartHour };
  const today = studyDay(nowIso, opts);
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  const recentSince =
    o.mistakesDays !== undefined && o.mistakesDays > 0
      ? studyDayStart(shiftDay(today, o.mistakesDays - 1), opts)
      : null;
  const [cards, logsToday, logsRecent, stored] = await Promise.all([
    store.cards.listByNotes(notes.map((n) => n.id)),
    store.reviews.listSince(studyDayStart(today, opts)),
    recentSince === null ? Promise.resolve([]) : store.reviews.listSince(recentSince),
    o.rootDeckId === undefined ? Promise.resolve(undefined) : store.sessions.get(o.rootDeckId),
  ]);
  const failed = stored?.['failedEver'];
  const lastRunFailed =
    Array.isArray(failed) && failed.every((x) => typeof x === 'string') ? failed : null;
  return {
    decks,
    presets,
    notes,
    cards,
    logsToday,
    logsRecent,
    lastRunFailed,
    ...(o.mistakesDays !== undefined ? { mistakesDays: o.mistakesDays } : {}),
    user,
    now: nowIso,
    timezone,
  };
}

/** Settings of every deck, resolved through presets and overrides. */
export function settingsOf(c: StudyContext): Map<Id, PresetSettings> {
  return resolveAllSettings(
    new Map(c.decks.map((d) => [d.id, d])),
    new Map(c.presets.map((p) => [p.id, p])),
    c.user.defaultPresetId,
  );
}

const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

function stepMs(step: string): number | null {
  const m = /^([1-9]\d*)([mhd])$/.exec(step);
  return m ? Number(m[1]) * UNIT_MS[m[2] as keyof typeof UNIT_MS] : null;
}

/** Steps from this length on get a warning: FSRS plans worse with long steps (ADR 0013). */
const LONG_STEP_MS = 12 * 3_600_000;

/**
 * Frozen session configuration from the resolved settings of the root deck (ADR 0008, 0013).
 * `warn` is called for unusable or very long steps.
 */
export function sessionConfigFrom(
  settings: PresetSettings,
  warn?: (message: string) => void,
): SessionConfig {
  const defaults = DEFAULT_SETTINGS.learningSteps ?? ['1m', '10m'];
  const parse = (raw: readonly string[]): number[] =>
    raw.map(stepMs).filter((x): x is number => x !== null);
  const fsrsSteps = parse(settings.learningSteps ?? defaults);
  let steps = parse(settings.sessionSteps ?? settings.learningSteps ?? defaults);
  if (steps.length === 0) {
    warn?.('All session steps are invalid, falling back to the default steps');
    steps = parse(defaults);
  }
  if ([...fsrsSteps, ...steps].some((ms) => ms >= LONG_STEP_MS)) {
    warn?.('A learning step is 12 hours or longer; FSRS plans better with short steps');
  }
  const learnAhead = stepMs(settings.learnAhead ?? DEFAULT_SETTINGS.learnAhead ?? '20m');
  // Cards that are not due are one list: `orderDue` replaces `order` and `subdeckMode` there.
  const dueOrder = settings.selection === 'due' ? settings.orderDue : undefined;
  return {
    selection: settings.selection,
    order: dueOrder?.order ?? settings.order,
    subdeckMode: dueOrder?.subdeckMode ?? settings.subdeckMode,
    failedHandling: settings.failedHandling,
    failedAfterN: settings.failedAfterN ?? DEFAULT_SETTINGS.failedAfterN ?? 10,
    learningStepsMs: steps,
    sessionStepsMs: steps,
    learnAheadMs: learnAhead ?? 1_200_000,
    maxRetryRounds: settings.maxRetryRounds ?? null,
    // Off-schedule runs only count for FSRS if the preset says so (ADR 0008 section 2).
    countsForFsrs: settings.selection === 'due' || settings.offScheduleRunsAffectFsrs,
    ratingScheme: settings.ratingScheme,
    resumeInterrupted: settings.resumeInterrupted,
    tiers: [...settings.showTier],
    mistakesScope: settings.mistakesScope ?? 'lastRun',
    mistakesDays: settings.mistakesDays ?? 7,
    ...(settings.filter ? { filter: settings.filter } : {}),
    ...(settings.studyLinkedOnFail ? { studyLinkedOnFail: true } : {}),
  };
}

/** Context data derived once per context and shared by all roots (deck counters read once). */
interface Prepared {
  opts: DayOptions;
  tree: DeckTreeNode[];
  nodes: Map<Id, DeckTreeNode>;
  parentOf: (id: Id) => Id | null;
  baseRemaining: Map<Id, DayCount>;
  /** Live cards per deck (note deck), in input order. */
  cardsByDeck: Map<Id, Card[]>;
  noteOfCard: Map<Id, Note>;
  /** Archived decks and everything below them. */
  archived: Set<Id>;
  /** Decks whose settings bury related cards. */
  buryDecks: Set<Id>;
}

const prepared = new WeakMap<StudyContext, Prepared>();

function prepare(c: StudyContext): Prepared {
  const hit = prepared.get(c);
  if (hit) return hit;
  const opts = dayOptionsOf(c);
  const tree = buildDeckTree(c.decks);
  const nodes = new Map<Id, DeckTreeNode>();
  const index = (n: DeckTreeNode): void => {
    nodes.set(n.deck.id, n);
    n.children.forEach(index);
  };
  tree.forEach(index);
  const parents = effectiveParents(new Map(c.decks.map((d) => [d.id, d])));
  const noteById = new Map<Id, Note>();
  for (const n of c.notes) if (!n.deletedAt) noteById.set(n.id, n);
  const cardsByDeck = new Map<Id, Card[]>();
  const noteOfCard = new Map<Id, Note>();
  const deckOfCard = new Map<Id, Id>();
  for (const card of c.cards) {
    const note = noteById.get(card.noteId);
    if (!note || card.deletedAt) continue;
    noteOfCard.set(card.id, note);
    deckOfCard.set(card.id, note.deckId);
    const list = cardsByDeck.get(note.deckId);
    if (list) list.push(card);
    else cardsByDeck.set(note.deckId, [card]);
  }
  const today = countToday(c.logsToday, (id) => deckOfCard.get(id), studyDay(c.now, opts), opts);
  const settings = settingsOf(c);
  const baseRemaining = remainingLimits(tree, settings, today);
  const buryDecks = new Set([...settings].filter(([, s]) => s.buryRelated).map(([id]) => id));
  const p: Prepared = {
    opts,
    tree,
    nodes,
    parentOf: (id) => parents.get(id) ?? null,
    baseRemaining,
    cardsByDeck,
    noteOfCard,
    archived: archivedDeckIds(c.decks),
    buryDecks,
  };
  prepared.set(c, p);
  return p;
}

/** Decks of the subtree in pre-order, without archived decks and their descendants. */
function subtreeDecks(rootId: Id, p: Prepared): Id[] {
  const out: Id[] = [];
  const visit = (n: DeckTreeNode): void => {
    if (p.archived.has(n.deck.id)) return;
    out.push(n.deck.id);
    n.children.forEach(visit);
  };
  const root = p.nodes.get(rootId);
  if (root) visit(root);
  return out;
}

function isBuried(card: Card, nowMs: number): boolean {
  return card.buriedUntil !== undefined && Date.parse(card.buriedUntil) > nowMs;
}

interface Candidate {
  card: Card;
  deckId: Id;
  deckOrder: number;
}

/**
 * Queue of a deck subtree (Konzept 4.8, ADR 0007): due learning steps, then due reviews,
 * then new cards by deck order and card position. Daily limits apply to reviews and new
 * cards via `mayTake`; learning steps are not limited. This is the selection `due`.
 */
export function buildQueue(rootId: Id, c: StudyContext, tiers?: readonly Tier[]): Queue {
  const p = prepare(c);
  const remaining = new Map<Id, DayCount>();
  for (const [id, r] of p.baseRemaining) remaining.set(id, { ...r });

  // Takes one allowance from the deck and its ancestors up to the studied deck: limits above
  // it are not part of this session.
  const take = (deckId: Id, kind: 'new' | 'review'): boolean => {
    if (!mayTake(deckId, rootId, kind, remaining, p.parentOf)) return false;
    let cur: Id | null = deckId;
    for (let n = 0; cur !== null && n <= c.decks.length; n++) {
      const r: DayCount | undefined = remaining.get(cur);
      if (r) r[kind] -= 1;
      if (cur === rootId) break;
      cur = p.parentOf(cur);
    }
    return true;
  };

  const nowMs = Date.parse(c.now);
  const candidates: Candidate[] = [];
  subtreeDecks(rootId, p).forEach((deckId, deckOrder) => {
    for (const card of p.cardsByDeck.get(deckId) ?? []) {
      if (card.suspended || isBuried(card, nowMs)) continue;
      if (tiers && !tiers.includes(p.noteOfCard.get(card.id)!.tier)) continue;
      candidates.push({ card, deckId, deckOrder });
    }
  });

  const byDue = (a: Card, b: Card) =>
    Date.parse(a.schedule.due) - Date.parse(b.schedule.due) || compareByPosition(a, b);
  const byDeck = (a: Candidate, b: Candidate) =>
    a.deckOrder - b.deckOrder || compareByPosition(a.card, b.card);

  const learning = candidates
    .filter(
      ({ card }) =>
        (card.schedule.state === 1 || card.schedule.state === 3) &&
        isDue(card.schedule, c.now, p.opts),
    )
    .map((e) => e.card)
    .sort(byDue);
  // `buryRelated`: at most one card per note. Learning steps are never dropped, but their note
  // is taken. A dropped sibling uses up no daily allowance.
  const usedNotes = new Set<Id>(learning.map((card) => card.noteId));
  const takeOne = (e: Candidate, kind: 'new' | 'review'): boolean => {
    const single = p.buryDecks.has(e.deckId);
    if (single && usedNotes.has(e.card.noteId)) return false;
    if (!take(e.deckId, kind)) return false;
    if (single) usedNotes.add(e.card.noteId);
    return true;
  };
  const review = candidates
    .filter(({ card }) => card.schedule.state === 2 && isDue(card.schedule, c.now, p.opts))
    .sort((a, b) => byDue(a.card, b.card))
    .filter((e) => takeOne(e, 'review'))
    .map((e) => e.card);
  const fresh = candidates
    .filter(({ card }) => card.schedule.state === 0 || card.schedule.status === 'new')
    .sort(byDeck)
    .filter((e) => takeOne(e, 'new'))
    .map((e) => e.card);
  return { learning, review, new: fresh };
}

export function flattenQueue(q: Queue): Card[] {
  return [...q.learning, ...q.review, ...q.new];
}

export interface DeckOverview {
  /** Due today within the daily limits: learning steps and reviews. */
  due: number;
  /** New cards of today within the daily limits. */
  new: number;
  /** Due or new, but held back today by a daily limit or a card of the same note. */
  waiting: number;
  /** All cards of the deck and its sub-decks, suspended ones included. */
  total: number;
  /**
   * Cards a session brings when the deck does not study what is due (`selection` `all` or
   * `filter`). Missing for `due` and for `mistakes`, whose cards depend on the last run.
   */
  session?: number;
}

/** What each deck holds and what is up today, from the deck's own settings. */
export function deckOverview(c: StudyContext): Map<Id, DeckOverview> {
  const p = prepare(c);
  const nowMs = Date.parse(c.now);
  const settings = settingsOf(c);
  const tree = buildDeckTree(c.decks);
  const out = new Map<Id, DeckOverview>();
  for (const deck of c.decks) {
    const own = settings.get(deck.id);
    // `showTier` of the counted deck, not of an ancestor (ADR 0010 section 8).
    const tiers = own?.showTier;
    const q = buildQueue(deck.id, c, tiers);
    let total = 0;
    let open = 0;
    const archived = p.archived.has(deck.id);
    for (const id of shownDeckIds(tree, deck.id)) {
      for (const card of p.cardsByDeck.get(id) ?? []) {
        total += 1;
        if (archived) continue;
        if (card.suspended || isBuried(card, nowMs)) continue;
        if (tiers && !tiers.includes(p.noteOfCard.get(card.id)!.tier)) continue;
        const { state, status } = card.schedule;
        if (state === 0 || status === 'new' || isDue(card.schedule, c.now, p.opts)) open += 1;
      }
    }
    const due = q.learning.length + q.review.length;
    const overview: DeckOverview = {
      due,
      new: q.new.length,
      waiting: open - due - q.new.length,
      total,
    };
    if (own && (own.selection === 'all' || own.selection === 'filter')) {
      overview.session = selectCards(deck.id, c, sessionConfigFrom(own)).length;
    }
    out.set(deck.id, overview);
  }
  return out;
}

/** Counts per deck: due (learning + review) and new. */
export function deckCounts(c: StudyContext): Map<Id, { due: number; new: number }> {
  return new Map([...deckOverview(c)].map(([id, o]) => [id, { due: o.due, new: o.new }]));
}

/** Whether the card's note passes the filter (AND between fields, OR inside a field). */
export function matchesFilter(note: Note, _card: Card, filter: SessionFilter): boolean {
  const { tags, tiers, cardTypes } = filter;
  if (tags && tags.length > 0 && !tags.some((t) => note.tags.includes(t))) return false;
  if (tiers && tiers.length > 0 && !tiers.includes(note.tier)) return false;
  if (cardTypes && cardTypes.length > 0 && !cardTypes.includes(note.type)) return false;
  return true;
}

/**
 * Cards of the session in subtree order (not yet arranged). Deleted cards and notes, archived
 * decks and (except for `due`, which also skips buried cards) suspended cards never appear.
 * `filter` is the filter of `selection: 'filter'`; without it, `config.filter` is used.
 */
export function selectCards(
  rootId: Id,
  c: StudyContext,
  config: SessionConfig,
  filter: SessionFilter | undefined = config.filter,
): Card[] {
  const p = prepare(c);
  if (config.selection === 'due') return flattenQueue(buildQueue(rootId, c, config.tiers));

  const pool: Card[] = [];
  for (const deckId of subtreeDecks(rootId, p)) {
    for (const card of p.cardsByDeck.get(deckId) ?? []) {
      if (card.suspended) continue;
      if (config.tiers && !config.tiers.includes(p.noteOfCard.get(card.id)!.tier)) continue;
      pool.push(card);
    }
  }
  switch (config.selection) {
    case 'all':
      return pool;
    case 'filter': {
      if (!filter) return pool;
      return pool.filter((card) => matchesFilter(p.noteOfCard.get(card.id)!, card, filter));
    }
    case 'mistakes': {
      const failed = new Set<Id>();
      if ((config.mistakesScope ?? 'lastRun') === 'lastRun') {
        for (const id of c.lastRunFailed ?? []) failed.add(id);
      } else {
        const days = c.mistakesDays ?? config.mistakesDays;
        if (days === undefined || !(days > 0)) {
          throw new KarteiError('validation', "mistakesScope 'days' needs a positive mistakesDays");
        }
        const opts = dayOptionsOf(c);
        const since = Date.parse(studyDayStart(shiftDay(studyDay(c.now, opts), days - 1), opts));
        for (const log of effectiveLogs(c.logsRecent)) {
          if (log.rating === 1 && Date.parse(log.at) >= since) failed.add(log.cardId);
        }
      }
      return pool.filter((card) => failed.has(card.id));
    }
  }
}

// Urgency classes of the `due` order: learning steps, then reviews, then new cards.
const CLASS_SPAN = 1e13; // larger than any due timestamp in ms

function urgencyKey(card: Card): number {
  const s = card.schedule;
  if (s.state === 0 || s.status === 'new') return 2 * CLASS_SPAN;
  const due = Date.parse(s.due);
  return (s.state === 1 || s.state === 3 ? 0 : CLASS_SPAN) + due;
}

/** Arranges the selected cards into the first pass (ADR 0008 section 2 table). */
export function orderCards(
  rootId: Id,
  cards: readonly Card[],
  c: StudyContext,
  config: SessionConfig,
  seed: number,
): SessionPlan {
  const p = prepare(c);
  const wanted = new Set(cards.map((card) => card.id));
  const dueKey: Record<Id, number> = {};
  const deckOf: Record<Id, Id> = {};
  const groups: CardGroup[] = [];
  for (const deckId of subtreeDecks(rootId, p)) {
    const own = (p.cardsByDeck.get(deckId) ?? []).filter((card) => wanted.has(card.id));
    if (own.length === 0) continue;
    for (const card of own) {
      deckOf[card.id] = deckId;
      dueKey[card.id] = urgencyKey(card);
    }
    own.sort(
      config.order === 'due'
        ? (a, b) => dueKey[a.id]! - dueKey[b.id]! || compareByPosition(a, b)
        : compareByPosition,
    );
    groups.push({ deckId, cardIds: own.map((card) => card.id) });
  }
  const cardIds = arrangeCards(groups, config.order, config.subdeckMode, seed, dueKey);
  return { cardIds, deckOf, seed };
}

/** Selection plus order: the plan of a new session. */
export function buildSessionPlan(
  rootId: Id,
  c: StudyContext,
  config: SessionConfig,
  seed: number,
): SessionPlan {
  return orderCards(rootId, selectCards(rootId, c, config, config.filter), c, config, seed);
}

/**
 * Plan from an ordered card list given from outside (exam study, prework; ADR 0019 sections 5
 * and 6). The order is kept as given. Unknown, duplicate and suspended cards, and cards of
 * deleted notes, are dropped. Cards may come from any deck: `deckOf` is the deck of the note.
 */
export function planFromCardList(
  cardIds: readonly Id[],
  c: StudyContext,
  seed: number,
): SessionPlan {
  const p = prepare(c);
  const byId = new Map(c.cards.map((card) => [card.id, card]));
  const ids: Id[] = [];
  const deckOf: Record<Id, Id> = {};
  for (const id of cardIds) {
    const card = byId.get(id);
    const note = card && p.noteOfCard.get(card.id);
    if (!card || !note || card.suspended || deckOf[id] !== undefined) continue;
    if (p.archived.has(note.deckId)) continue;
    deckOf[id] = note.deckId;
    ids.push(id);
  }
  return { cardIds: ids, deckOf, seed };
}
