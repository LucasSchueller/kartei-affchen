import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { archivedDeckIds, type Id } from '@kartei/core';
import {
  dayBudget,
  forecastLoad,
  snapshotFromSettings,
  summarizeLoad,
  type DayLoad,
  type LoadSummary,
} from '@kartei/scheduler';
import { settingsOf } from '@kartei/session';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { loadPlanningContext, planningCards, type PlanningContext } from './context';

export interface Load extends LoadSummary {
  days: DayLoad[];
}

/** Forecast for the next 30 days; archived decks and suspended cards do not count. */
export async function loadForecast(c: PlanningContext): Promise<Load> {
  const archived = archivedDeckIds(c.study.decks);
  const settings = settingsOf(c.study);
  const noteById = new Map(c.study.notes.map((n) => [n.id, n]));
  const cards: { deckId: Id; schedule: PlanningContext['study']['cards'][number]['schedule'] }[] =
    [];
  const fresh = new Map<Id, number>();
  for (const card of planningCards(c)) {
    const note = noteById.get(card.noteId);
    if (!note) continue;
    if (card.schedule.state !== 0) cards.push({ deckId: note.deckId, schedule: card.schedule });
    else if (settings.get(note.deckId)?.showTier.includes(note.tier)) {
      fresh.set(note.deckId, (fresh.get(note.deckId) ?? 0) + 1);
    }
  }
  const decks = c.study.decks.flatMap((deck) => {
    const own = settings.get(deck.id);
    if (!own || archived.has(deck.id)) return [];
    return [
      {
        id: deck.id,
        parentId: deck.parentId,
        newPerDay: own.newPerDay,
        snapshot: snapshotFromSettings(own, null, c.day),
        newCards: fresh.get(deck.id) ?? 0,
      },
    ];
  });
  const days = await forecastLoad({
    now: c.study.now,
    day: c.day,
    cards,
    decks,
    estimate: c.estimate,
  });
  const budgets = days.map((d) => dayBudget(d.day, c.dayPlans, c.dayKinds, c.defaultDailyMinutes));
  return { days, ...summarizeLoad(days, budgets) };
}

export type LoadState = { status: 'loading' | 'error' } | { status: 'ready'; value: Load };

/**
 * Live forecast. The store is read inside the live query, the scheduler runs outside of it:
 * foreign promises would leave the database zone.
 */
export function useLoadForecast(): LoadState {
  const { t } = useTranslation();
  const context = useLive((s) => loadPlanningContext(s, new Date(), t), [t]);
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  useEffect(() => {
    if (context.status === 'error') setState({ status: 'error' });
    if (context.status !== 'ready') return;
    let cancelled = false;
    loadForecast(context.value).then(
      (value) => {
        if (!cancelled) setState({ status: 'ready', value });
      },
      (err: unknown) => {
        if (cancelled) return;
        logActionError('planning', err);
        setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [context]);
  return state;
}

/** Whether the warning applies: over budget, and fewer new cards would actually help. */
export const needsWarning = (load: Load): boolean =>
  load.overBudget && load.days.some((d) => d.newCards > 0);

export const roundMinutes = (minutes: number): number => Math.round(minutes * 10) / 10;
