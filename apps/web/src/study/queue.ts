import {
  buildDeckTree,
  compareByPosition,
  descendantIds,
  effectiveParents,
  resolveAllSettings,
  type Card,
  type Deck,
  type Id,
  type IsoDateTime,
  type KarteiStore,
  type Note,
  type Preset,
  type PresetSettings,
  type ReviewLog,
  type UserSettings,
} from '@kartei/core';
import {
  countToday,
  isDue,
  mayTake,
  remainingLimits,
  studyDay,
  studyDayStart,
  type DayCount,
  type DayOptions,
} from '@kartei/scheduler';

/** Everything the queue needs, loaded once (pure input for {@link buildQueue}). */
export interface StudyContext {
  decks: Deck[];
  presets: Preset[];
  notes: Note[];
  cards: Card[];
  /** Logs of the current study day (or later). */
  logsToday: ReviewLog[];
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

/** Reads all data needed for queues. Works offline (local store only). */
export async function loadStudyContext(store: KarteiStore, now: Date): Promise<StudyContext> {
  const [decks, presets, user] = await Promise.all([
    store.decks.list(),
    store.presets.list(),
    store.settings.getUser(),
  ]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nowIso = now.toISOString();
  const opts = { timezone: user.timezone ?? timezone, dayStartHour: user.dayStartHour };
  const notes = await store.notes.listByDecks(decks.map((d) => d.id));
  const [cards, logsToday] = await Promise.all([
    store.cards.listByNotes(notes.map((n) => n.id)),
    store.reviews.listSince(studyDayStart(studyDay(nowIso, opts), opts)),
  ]);
  return { decks, presets, notes, cards, logsToday, user, now: nowIso, timezone };
}

/** Settings of every deck, resolved through presets and overrides. */
export function settingsOf(c: StudyContext): Map<Id, PresetSettings> {
  return resolveAllSettings(
    new Map(c.decks.map((d) => [d.id, d])),
    new Map(c.presets.map((p) => [p.id, p])),
    c.user.defaultPresetId,
  );
}

interface Candidate {
  card: Card;
  deckId: Id;
  deckOrder: number;
}

/**
 * Queue of a deck subtree (Konzept 4.8, ADR 0007): due learning steps, then due reviews,
 * then new cards by deck order and card position. Daily limits apply to reviews and new
 * cards via `mayTake`; learning steps are not limited.
 */
export function buildQueue(rootId: Id, c: StudyContext): Queue {
  const opts = dayOptionsOf(c);
  const tree = buildDeckTree(c.decks);
  const order = new Map(descendantIds(tree, rootId).map((id, i) => [id, i]));
  const parents = effectiveParents(new Map(c.decks.map((d) => [d.id, d])));
  const parentOf = (id: Id): Id | null => parents.get(id) ?? null;
  const deckOfNote = new Map(c.notes.map((n) => [n.id, n.deckId]));
  const cardsById = new Map(c.cards.map((card) => [card.id, card]));
  const deckOfCard = (cardId: Id): Id | undefined => {
    const card = cardsById.get(cardId);
    return card ? deckOfNote.get(card.noteId) : undefined;
  };
  const today = countToday(c.logsToday, deckOfCard, studyDay(c.now, opts), opts);
  const remaining = remainingLimits(tree, settingsOf(c), today);

  // Takes one allowance from the deck and its ancestors up to the studied deck: limits above
  // it are not part of this session.
  const take = (deckId: Id, kind: 'new' | 'review'): boolean => {
    if (!mayTake(deckId, rootId, kind, remaining, parentOf)) return false;
    let cur: Id | null = deckId;
    for (let n = 0; cur !== null && n <= c.decks.length; n++) {
      const r: DayCount | undefined = remaining.get(cur);
      if (r) r[kind] -= 1;
      if (cur === rootId) break;
      cur = parentOf(cur);
    }
    return true;
  };

  const now = Date.parse(c.now);
  const candidates: Candidate[] = [];
  for (const card of c.cards) {
    if (card.suspended) continue;
    if (card.buriedUntil !== undefined && Date.parse(card.buriedUntil) > now) continue;
    const deckId = deckOfNote.get(card.noteId);
    const deckOrder = deckId === undefined ? undefined : order.get(deckId);
    if (deckId === undefined || deckOrder === undefined) continue;
    candidates.push({ card, deckId, deckOrder });
  }

  const byDue = (a: Card, b: Card) =>
    Date.parse(a.schedule.due) - Date.parse(b.schedule.due) || compareByPosition(a, b);
  const byDeck = (a: Candidate, b: Candidate) =>
    a.deckOrder - b.deckOrder || compareByPosition(a.card, b.card);

  const learning = candidates
    .filter(
      ({ card }) =>
        (card.schedule.state === 1 || card.schedule.state === 3) &&
        isDue(card.schedule, c.now, opts),
    )
    .map((e) => e.card)
    .sort(byDue);
  const review = candidates
    .filter(({ card }) => card.schedule.state === 2 && isDue(card.schedule, c.now, opts))
    .sort((a, b) => byDue(a.card, b.card))
    .filter((e) => take(e.deckId, 'review'))
    .map((e) => e.card);
  const fresh = candidates
    .filter(({ card }) => card.schedule.state === 0 || card.schedule.status === 'new')
    .sort(byDeck)
    .filter((e) => take(e.deckId, 'new'))
    .map((e) => e.card);
  return { learning, review, new: fresh };
}

export function flattenQueue(q: Queue): Card[] {
  return [...q.learning, ...q.review, ...q.new];
}

/** Counts shown per deck in the deck tree: due (learning + review) and new. */
export function deckCounts(c: StudyContext): Map<Id, { due: number; new: number }> {
  const out = new Map<Id, { due: number; new: number }>();
  for (const deck of c.decks) {
    const q = buildQueue(deck.id, c);
    out.set(deck.id, { due: q.learning.length + q.review.length, new: q.new.length });
  }
  return out;
}
