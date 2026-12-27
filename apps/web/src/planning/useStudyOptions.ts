import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id, KarteiStore } from '@kartei/core';
import { loadStudyContext } from '@kartei/session';
import { logActionError } from '../errors/logAction';
import { examSessionIds } from '../exams/examData';
import { readMockList } from '../exams/mockList';
import { MARKED_LIST, markedCardIds } from '../study/marked';
import { noteOfList } from '../study/noteList';
import { preworkFor } from './budget';
import { loadPlanningContext } from './context';
import { withBudgetLimit } from './limitedStore';

/** What the study page needs on top of the plain selection: store, card list, timer. */
export interface StudyOptions {
  store: KarteiStore;
  cardList?: readonly Id[];
  /** Keeps the interrupted session of this list apart from other lists (session controller). */
  cardListKind?: string;
  pomodoro: boolean;
}

/**
 * Resolves the extras of a session start (ADR 0019 sections 5 to 7). `list` names a card list:
 * `note:<noteId>` (the cards of one note), `marked` (marked cards of the deck), `exam:<examId>`,
 * `prework:<date>` or `mock:<mockExamId>`. Without it the budget lowers the new-card limit of the deck.
 * Returns null while loading. A failure falls back to the plain session, never blocks learning.
 */
export function useStudyOptions(
  store: KarteiStore,
  deckId: Id,
  list: string | undefined,
): StudyOptions | null {
  const { t } = useTranslation();
  // A language change must not rebuild the options: that would restart a running session.
  const tRef = useRef(t);
  tRef.current = t;
  const [options, setOptions] = useState<StudyOptions | null>(null);
  useEffect(() => {
    // Always the current language, without making the language a dependency.
    /* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
    const tr = ((...args: any[]) => (tRef.current as any)(...args)) as typeof t;
    /* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
    let cancelled = false;
    setOptions(null);
    async function resolve(): Promise<StudyOptions> {
      const noteId = noteOfList(list);
      if (list !== undefined && noteId !== undefined) {
        const cards = await store.cards.listByNotes([noteId]);
        const cardList = cards.sort((a, b) => a.ordinal - b.ordinal).map((c) => c.id);
        return { store, pomodoro: true, cardList, cardListKind: list };
      }
      if (list?.startsWith('exam:')) {
        const cardList = await examSessionIds(store, list.slice(5), tr);
        return { store, pomodoro: true, cardList };
      }
      if (list?.startsWith('prework:')) {
        const work = preworkFor(await loadPlanningContext(store, new Date(), tr));
        return { store, pomodoro: true, cardList: work?.cardIds ?? [] };
      }
      if (list?.startsWith('mock:')) {
        // Wrong answers of a mock exam, kept for this tab.
        return { store, pomodoro: true, cardList: readMockList(list.slice(5)) };
      }
      if (list === MARKED_LIST) {
        const ctx = await loadStudyContext(store, new Date());
        const cardList = markedCardIds(ctx, deckId, Math.floor(Math.random() * 0x100000000));
        return { store, pomodoro: true, cardList, cardListKind: MARKED_LIST };
      }
      return { store: await withBudgetLimit(store, deckId, tr), pomodoro: true };
    }
    void resolve()
      .catch((err: unknown) => {
        if (!cancelled) logActionError('planning', err);
        return { store, pomodoro: true } satisfies StudyOptions;
      })
      .then((o) => {
        if (!cancelled) setOptions(o);
      });
    return () => {
      cancelled = true;
    };
  }, [store, deckId, list]);
  return options;
}
