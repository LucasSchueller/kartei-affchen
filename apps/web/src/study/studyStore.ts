import {
  newId,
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
import { buildQueue, flattenQueue, loadStudyContext, settingsOf } from './queue';

export interface StudyEntry {
  card: Card;
  note: Note;
  deck: Deck;
  settings: PresetSettings;
}

export type StudyState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'active' | 'done';
      entries: StudyEntry[];
      index: number;
      revealed: boolean;
      /** Schedules after each rating of the current card; null while computing. */
      previews: Record<Grade, CardSchedule> | null;
      /** Instant the current card was shown (for `durationMs`). */
      shownAt: number;
      reviewed: number;
      /** Last save failed; the same card stays and can be rated again. */
      saveFailed: boolean;
    };

export interface StudyStore {
  getState(): StudyState;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  reveal(): void;
  rate(grade: Grade): Promise<void>;
}

export interface StudyStoreOptions {
  store: KarteiStore;
  rootId: Id;
  now?: () => Date;
}

/** A failed card still in a learning step comes back at the end of the run (`endOfRun`). */
function staysInRun(grade: Grade, s: CardSchedule): boolean {
  return grade === 1 && (s.state === 1 || s.state === 3) && s.scheduledDays === 0;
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
  const listeners = new Set<() => void>();
  const set = (next: StudyState) => {
    state = next;
    for (const l of [...listeners]) l();
  };

  /** Shows the entry at `index` and computes the interval preview of its four ratings. */
  function show(entries: StudyEntry[], index: number, reviewed: number): void {
    const entry = entries[index];
    if (!entry) {
      set({
        status: 'done',
        entries,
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
        show(entries, 0, 0);
      } catch {
        set({ status: 'error' });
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
        let saved = after;
        // The log is always stored; 'stale' means another tab changed the card meanwhile.
        if ((await store.reviews.record(log, after, before)) === 'stale') {
          saved = await recomputeSchedule(
            entry.card.id,
            await store.reviews.listByCard(entry.card.id),
          );
          await store.cards.setSchedule(entry.card.id, saved);
        }
        const entries = [...current.entries];
        if (staysInRun(grade, saved))
          entries.push({ ...entry, card: { ...entry.card, schedule: saved } });
        show(entries, current.index + 1, current.reviewed + 1);
      } catch {
        set({ ...current, saveFailed: true });
      } finally {
        busy = false;
      }
    },
  };
}
