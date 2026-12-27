import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { buildDeckTree } from '@kartei/core';
import { useLive } from '../store/useLive';
import { preworkFor, todayBudget } from './budget';
import { formatDate } from './calendar';
import { loadPlanningContext } from './context';
import { dayKindViews } from './dayKinds';

/** Re-runs the query once a minute, so the day change and passing time are noticed. */
function useMinute(): number {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return minute;
}

/**
 * "Today: N minutes" with a link to the planning, and the prework hint on a day with free time
 * (ADR 0019 section 5). Shows nothing while loading and never an alarm.
 */
export function TodayPlan() {
  const { t, i18n } = useTranslation();
  const minute = useMinute();
  const live = useLive(
    async (s) => {
      const ctx = await loadPlanningContext(s, new Date(), t);
      const rootDeck = buildDeckTree(ctx.study.decks).find((n) => !n.deck.archived)?.deck.id;
      const prework = preworkFor(ctx);
      return {
        budget: todayBudget(ctx),
        kinds: dayKindViews(ctx.study.user, t),
        prework: prework && rootDeck ? { ...prework, rootDeck } : null,
      };
    },
    [t],
    { refresh: minute },
  );
  if (live.status !== 'ready') return null;
  const { budget, kinds, prework } = live.value;
  const kind = kinds.find((k) => k.key === budget.kindKey);
  // Without a limit there is nothing to say; the planning is one tap away in the tab bar.
  const plain = budget.minutes === null && !kind;
  if (plain && !prework) return null;
  return (
    <div className="flex flex-col gap-2">
      {!plain && (
        <Link
          to="/planung"
          data-testid="today-budget"
          className="ka-link text-secondary no-underline"
        >
          {budget.minutes === null
            ? t('planning.today.noLimit')
            : t('planning.today.minutes', { count: budget.minutes })}
          {kind ? ` · ${kind.label}` : ''}
        </Link>
      )}
      {prework && (
        <div className="ka-glass flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="min-w-0 flex-1">
            {t('planning.prework.text', {
              weekday: formatDate(prework.suggestion.forDate, i18n.language, { weekday: 'long' }),
              count: prework.cardIds.length,
            })}
          </p>
          <Link
            to="/study/$deckId"
            params={{ deckId: prework.rootDeck }}
            search={{ list: `prework:${prework.suggestion.forDate}` }}
            className="ka-btn ka-btn--secondary ka-btn--compact"
          >
            {t('planning.prework.start')}
          </Link>
        </div>
      )}
    </div>
  );
}
