import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { buildDeckTree, descendantIds, type Id } from '@kartei/core';
import { studyDay } from '@kartei/scheduler';
import { useLive } from '../store/useLive';
import { formatDate } from '../planning/calendar';

/** Note on the deck page when an upcoming exam covers the deck (ADR 0019 section 6). */
export function ExamHint({ deckId }: { deckId: Id }) {
  const { t, i18n } = useTranslation();
  const live = useLive(
    async (s) => {
      const [exams, decks, user] = await Promise.all([
        s.exams.list(),
        s.decks.list(),
        s.settings.getUser(),
      ]);
      const today = studyDay(new Date().toISOString(), {
        timezone: user.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        dayStartHour: user.dayStartHour,
      });
      const tree = buildDeckTree(decks);
      return exams
        .filter(
          (e) =>
            e.date >= today &&
            e.scope.deckIds.some((id) => descendantIds(tree, id).includes(deckId)),
        )
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    [deckId],
  );
  if (live.status !== 'ready' || live.value.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" data-testid="exam-hint">
      {live.value.map((exam) => (
        <li key={exam.id} className="ka-glass px-4 py-2 text-sm">
          {t('exams.hint', {
            name: exam.name,
            date: formatDate(exam.date, i18n.language, { day: 'numeric', month: 'long' }),
          })}{' '}
          <Link to="/pruefungen" className="ka-link">
            {t('exams.hintLink')}
          </Link>
        </li>
      ))}
    </ul>
  );
}
