import {
  newId,
  toKarteiError,
  type Card,
  type CardSchedule,
  type Deck,
  type Id,
  type KarteiStore,
  type Note,
  type PresetSettings,
  type ReviewLog,
} from '@kartei/core';
import {
  applyReview,
  previewReview,
  recomputeSchedule,
  snapshotFromSettings,
  type Grade,
} from '@kartei/scheduler';
import { buildQueue, flattenQueue, loadStudyContext, settingsOf } from '@kartei/session';
import { logger } from '../errors/logger';

export interface StudyEntry {
  card: Card;
  note: Note;
  deck: Deck;
  settings: PresetSettings;
}

export type StudyState =
  | { status: 'loading' }
  | { status: 'error'; error?: unknown }
  | {
      status: 'active' | 'done' | 'waiting';
      entries: StudyEntry[];
      /** Cards in a learning step whose `due` lies ahead; they re-enter the run when due. */
      waiting: StudyEntry[];
      /** Earliest `due` (epoch ms) of the waiting cards while status is 'waiting'. */
      nextDue: number | null;
      index: number;
      revealed: boolean;
      /** Schedules after each rating of the current card; null while computing. */
      previews: Record<Grade, CardSchedule> | null;
      /** Instant the current card was shown (for `durationMs`). */
      shownAt: number;
      reviewed: number;
      /** Last save failed; the same card stays and can be rated again. */
      saveFailed: boolean;
      /** The error of the failed save (shown with its code, e.g. `storage_quota`). */
      saveError?: unknown;
      /** Grade of the failed save, so "try again" repeats it. */
      saveGrade?: Grade;
    };

export interface StudyStore {
  getState(): StudyState;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  reveal(): void;
  rate(grade: Grade): Promise<void>;
  /** Releases waiting cards that became due (call when the wait is over). */
  tick(): void;
}

export interface StudyStoreOptions {
  store: KarteiStore;
  rootId: Id;
  now?: () => Date;
}

/** A card in a learning step comes back in this session once its `due` is reached. */
function inLearningStep(s: CardSchedule): boolean {
  return (s.state === 1 || s.state === 3) && s.scheduledDays === 0;
}

/**
 * Minimal study session (M1; the full session engine follows in M2). Framework-free state
 * container with the `useSyncExternalStore` contract.
 */
export function createStudyStore({
  store,
  rootId,
  now = () => new Date(),
}: StudyStoreOptions): StudyStore {
  let state: StudyState = { status: 'loading' };
  let busy = false;
  /** A log stored by a rating whose follow-up write failed: a retry must not log again. */
  let recorded: { cardId: Id } | null = null;
  const listeners = new Set<() => void>();
  const set = (next: StudyState) => {
    state = next;
    for (const l of [...listeners]) l();
  };

  /**
   * Moves to `index`: releases waiting cards that are due, shows the card, or reports
   * waiting/done when nothing is left.
   */
  function show(all: StudyEntry[], index: number, reviewed: number, waitingIn: StudyEntry[]): void {
    const t = now().getTime();
    const released = waitingIn
      .filter((e) => Date.parse(e.card.schedule.due) <= t)
      .sort((x, y) => Date.parse(x.card.schedule.due) - Date.parse(y.card.schedule.due));
    const waiting = waitingIn.filter((e) => !released.includes(e));
    const entries = released.length > 0 ? [...all, ...released] : all;
    const entry = entries[index];
    if (!entry) {
      const nextDue = waiting.length
        ? Math.min(...waiting.map((e) => Date.parse(e.card.schedule.due)))
        : null;
      set({
        status: nextDue === null ? 'done' : 'waiting',
        entries,
        waiting,
        nextDue,
        index,
        revealed: false,
        previews: null,
        shownAt: 0,
        reviewed,
        saveFailed: false,
      });
      return;
    }
    set({
      status: 'active',
      entries,
      waiting,
      nextDue: null,
      index,
      revealed: false,
      previews: null,
      shownAt: now().getTime(),
      reviewed,
      saveFailed: false,
    });
    // Not awaited: rating must not wait for the preview of the next card.
    void previewReview({
      cardId: entry.card.id,
      before: entry.card.schedule,
      at: now().toISOString(),
      snapshot: snapshotFromSettings(entry.settings),
    }).then(
      (previews) => {
        if (state.status === 'active' && state.index === index && state.entries === entries) {
          set({ ...state, previews });
        }
      },
      () => undefined, // the buttons then show no interval
    );
  }

  /** Recomputes the schedule from all logs of the card and writes it. */
  async function repair(cardId: Id): Promise<CardSchedule> {
    const schedule = await recomputeSchedule(cardId, await store.reviews.listByCard(cardId));
    await store.cards.setSchedule(cardId, schedule);
    return schedule;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async start() {
      try {
        const ctx = await loadStudyContext(store, now());
        const settings = settingsOf(ctx);
        const notes = new Map(ctx.notes.map((n) => [n.id, n]));
        const decks = new Map(ctx.decks.map((d) => [d.id, d]));
        const entries: StudyEntry[] = [];
        for (const card of flattenQueue(buildQueue(rootId, ctx))) {
          const note = notes.get(card.noteId);
          const deck = note && decks.get(note.deckId);
          const s = deck && settings.get(deck.id);
          if (note && deck && s) entries.push({ card, note, deck, settings: s });
        }
        show(entries, 0, 0, []);
      } catch (e) {
        logger.error('loading the study queue failed', { err: e, code: toKarteiError(e).code });
        set({ status: 'error', error: e });
      }
    },

    tick() {
      if (state.status === 'waiting') {
        show(state.entries, state.index, state.reviewed, state.waiting);
      }
    },

    reveal() {
      if (state.status === 'active' && !state.revealed) set({ ...state, revealed: true });
    },

    async rate(grade) {
      if (busy || state.status !== 'active' || !state.revealed) return;
      const current = state;
      const entry = current.entries[current.index];
      if (!entry) return;
      busy = true;
      try {
        let saved: CardSchedule;
        if (recorded?.cardId === entry.card.id) {
          // The log is already stored (stale path failed before): only repeat the repair.
          saved = await repair(entry.card.id);
        } else {
          const at = now();
          const before = entry.card.schedule;
          const snapshot = snapshotFromSettings(entry.settings);
          const after = await applyReview({
            cardId: entry.card.id,
            before,
            grade,
            at: at.toISOString(),
            snapshot,
          });
          const log: ReviewLog = {
            id: newId(),
            cardId: entry.card.id,
            at: at.toISOString(),
            rating: grade,
            durationMs: Math.max(0, Math.round(at.getTime() - current.shownAt)),
            mode: 'scheduled',
            countedForFsrs: true,
            kind: 'review',
            fsrsBefore: before,
            fsrsAfter: after,
            scheduler: snapshot,
            deviceId: await store.settings.getDeviceId(),
          };
          saved = after;
          // The log is always stored; 'stale' means another tab changed the card meanwhile.
          if ((await store.reviews.record(log, after, before)) === 'stale') {
            recorded = { cardId: entry.card.id };
            saved = await repair(entry.card.id);
          }
        }
        recorded = null;
        const waiting = inLearningStep(saved)
          ? [...current.waiting, { ...entry, card: { ...entry.card, schedule: saved } }]
          : current.waiting;
        show(current.entries, current.index + 1, current.reviewed + 1, waiting);
      } catch (e) {
        // nothing was lost: the card stays and can be rated again (the log was not stored)
        logger.error('saving the rating failed', { err: e, code: toKarteiError(e).code });
        set({ ...current, saveFailed: true, saveError: e, saveGrade: grade });
      } finally {
        busy = false;
      }
    },
  };
}
