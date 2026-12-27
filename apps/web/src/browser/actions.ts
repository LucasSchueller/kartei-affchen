/**
 * Bulk actions of the card browser. Each runs item by item, so a failure leaves the items
 * before it saved and the result says how many.
 */
import { canEdit, generateCardsChecked, parseFields } from '@kartei/card-types';
import {
  cardIdFor,
  newId,
  resolveSettings,
  REVIEW_NEEDED_FLAG,
  scheduleEquals,
  isMarked,
  withMark,
  type Id,
  type KarteiStore,
  type Note,
  type Patch,
} from '@kartei/core';
import {
  createResetLog,
  effectiveLogs,
  initialSchedule,
  resetFilter,
  recomputeSchedule,
  shiftDay,
  snapshotFromSettings,
  studyDay,
  studyDayStart,
  type DayOptions,
} from '@kartei/scheduler';
import { cardTypeRegistry } from '../card-types/registry';
import { logActionError } from '../errors/logAction';

export interface ActionResult {
  /** Items changed and saved. */
  done: number;
  total: number;
  /** Items left alone because changing them is not safe or they are gone. */
  skipped: number;
  /** Set if the run was aborted. */
  error?: unknown;
}

type Outcome = 'done' | 'unchanged' | 'skipped';

async function each(ids: readonly Id[], step: (id: Id) => Promise<Outcome>): Promise<ActionResult> {
  const result: ActionResult = { done: 0, total: ids.length, skipped: 0 };
  for (const id of ids) {
    try {
      const outcome = await step(id);
      if (outcome === 'done') result.done += 1;
      else if (outcome === 'skipped') result.skipped += 1;
    } catch (err) {
      logActionError('browser', err);
      return { ...result, error: err };
    }
  }
  return result;
}

/**
 * Changes a note without ever losing cards: `notes.update` reconciles the cards with the specs,
 * so notes of unknown or newer types, with unreadable fields or with cards the specs would not
 * produce are skipped.
 */
function changeNotes(
  store: KarteiStore,
  noteIds: readonly Id[],
  change: (note: Note) => Patch<Note> | null,
): Promise<ActionResult> {
  return each(noteIds, async (id) => {
    const note = await store.notes.get(id);
    if (!note) return 'skipped';
    const patch = change(note);
    if (!patch) return 'unchanged';
    const def = cardTypeRegistry.get(note.type);
    if (!def || !canEdit(def, note)) return 'skipped';
    let specs;
    try {
      specs = generateCardsChecked(def, parseFields(def, note.fields, note.typeVersion));
    } catch (err) {
      logActionError('browser', err);
      return 'skipped';
    }
    const kept = new Set(specs.map((spec) => cardIdFor(id, spec.key)));
    const cards = await store.cards.listByNotes([id]);
    if (cards.some((card) => !kept.has(card.id))) return 'skipped';
    await store.notes.update(id, patch, specs);
    return 'done';
  });
}

export const moveNotes = (store: KarteiStore, noteIds: readonly Id[], deckId: Id) =>
  changeNotes(store, noteIds, (note) => (note.deckId === deckId ? null : { deckId }));

export const addTags = (store: KarteiStore, noteIds: readonly Id[], tags: readonly string[]) =>
  changeNotes(store, noteIds, (note) => {
    const missing = tags.filter((tag) => !note.tags.includes(tag));
    return missing.length > 0 ? { tags: [...note.tags, ...missing] } : null;
  });

export const removeTags = (store: KarteiStore, noteIds: readonly Id[], tags: readonly string[]) =>
  changeNotes(store, noteIds, (note) => {
    const gone = new Set(tags.map((tag) => tag.toLocaleLowerCase('de')));
    const kept = note.tags.filter((tag) => !gone.has(tag.toLocaleLowerCase('de')));
    return kept.length < note.tags.length ? { tags: kept } : null;
  });

export const deleteNotes = (store: KarteiStore, noteIds: readonly Id[]) =>
  each(noteIds, async (id) => {
    if (!(await store.notes.get(id))) return 'skipped';
    await store.notes.softDelete(id);
    return 'done';
  });

export const setSuspended = (store: KarteiStore, cardIds: readonly Id[], suspended: boolean) =>
  each(cardIds, async (id) => {
    const card = await store.cards.get(id);
    if (!card) return 'skipped';
    if (card.suspended === suspended) return 'unchanged';
    await store.cards.update(id, { suspended });
    return 'done';
  });

export function buryUntilTomorrow(
  store: KarteiStore,
  cardIds: readonly Id[],
  now: Date,
  day: DayOptions,
): Promise<ActionResult> {
  const until = studyDayStart(shiftDay(studyDay(now.toISOString(), day), 1), day);
  return each(cardIds, async (id) => {
    const card = await store.cards.get(id);
    if (!card) return 'skipped';
    if (card.buriedUntil === until) return 'unchanged';
    await store.cards.update(id, { buriedUntil: until });
    return 'done';
  });
}

export const setReviewNeeded = (store: KarteiStore, cardIds: readonly Id[], needed: boolean) =>
  each(cardIds, async (id) => {
    const card = await store.cards.get(id);
    if (!card) return 'skipped';
    const flags = card.flags ?? [];
    if (flags.includes(REVIEW_NEEDED_FLAG) === needed) return 'unchanged';
    await store.cards.update(id, {
      flags: needed
        ? [...flags, REVIEW_NEEDED_FLAG]
        : flags.filter((flag) => flag !== REVIEW_NEEDED_FLAG),
    });
    return 'done';
  });

/** Sets or removes the user's own mark. The schedule stays as it is. */
export const setMarked = (store: KarteiStore, cardIds: readonly Id[], marked: boolean) =>
  each(cardIds, async (id) => {
    const card = await store.cards.get(id);
    if (!card) return 'skipped';
    if (isMarked(card) === marked) return 'unchanged';
    await store.cards.update(id, { flags: withMark(card.flags, marked) });
    return 'done';
  });

/** Saves the note on the mark of a card; an empty text removes it. */
export const setMarkNote = (store: KarteiStore, cardId: Id, text: string) =>
  each([cardId], async (id) => {
    const card = await store.cards.get(id);
    if (!card) return 'skipped';
    const markNote = text.trim();
    if ((card.markNote ?? '') === markNote) return 'unchanged';
    // Empty instead of removed: sync merges the field like any other value.
    await store.cards.update(id, { markNote });
    return 'done';
  });

/**
 * Puts cards back to new. Writes a 'reset' log (not only the schedule), because sync recomputes
 * the schedule from the logs.
 */
export async function resetCards(
  store: KarteiStore,
  cardIds: readonly Id[],
  now: Date,
  day: DayOptions,
): Promise<ActionResult> {
  return each(cardIds, async (id) => {
    const card = await store.cards.get(id);
    const note = card && (await store.notes.get(card.noteId));
    if (!card || !note) return 'skipped';
    const logs = await store.reviews.listByCard(id);
    const isVoid = resetFilter(id, logs);
    const fresh = effectiveLogs(logs).every(isVoid);
    if (fresh && scheduleEquals(card.schedule, initialSchedule())) return 'unchanged';
    const [decks, presets, user, deviceId] = await Promise.all([
      store.decks.list(),
      store.presets.list(),
      store.settings.getUser(),
      store.settings.getDeviceId(),
    ]);
    const settings = resolveSettings(
      note.deckId,
      new Map(decks.map((d) => [d.id, d])),
      new Map(presets.map((p) => [p.id, p])),
      user.defaultPresetId,
    );
    const log = createResetLog({
      id: newId(),
      cardId: id,
      before: card.schedule,
      logs,
      at: now.toISOString(),
      deviceId,
      snapshot: snapshotFromSettings(settings, null, day),
    });
    const stored = await store.reviews.record(log, initialSchedule(), card.schedule);
    if (stored === 'gone') return 'skipped';
    // another tab rated the card meanwhile: the logs decide
    if (stored === 'stale') {
      const all = await store.reviews.listByCard(id);
      await store.cards.setSchedule(id, await recomputeSchedule(id, all));
    }
    return 'done';
  });
}
