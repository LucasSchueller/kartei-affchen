import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { extraMinutesFor } from '@kartei/scheduler';
import { Icon, Progress } from '@kartei/ui';
import { formatDate } from './calendar';
import { shortfallText } from './planText';
import type { PlanData, PlanExam } from './studyPlan';

function ExamStatus({ entry, data }: { entry: PlanExam; data: PlanData }) {
  const { t, i18n } = useTranslation();
  const { exam, outlook, topics } = entry;
  const extra = useMemo(
    () =>
      outlook.enough || outlook.beyond
        ? null
        : extraMinutesFor(data.prepared, data.budgetOf, exam.id),
    [data, exam.id, outlook],
  );
  if (topics.length === 0 || outlook.beyond) {
    return <p>{t(topics.length === 0 ? 'plan.exam.noCards' : 'plan.exam.beyond')}</p>;
  }
  if (outlook.enough) {
    return (
      <p className="flex items-start gap-2" data-testid="plan-outlook">
        <Icon name="circleCheck" size={20} className="mt-0.5 flex-none text-success" />
        <span>
          <strong className="font-medium">{t('plan.exam.enough')}</strong>{' '}
          {outlook.doneOn === null
            ? t('plan.exam.allSeen')
            : t('plan.exam.doneOn', {
                date: formatDate(outlook.doneOn, i18n.language, { day: 'numeric', month: 'long' }),
              })}
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2" data-testid="plan-outlook">
      <Icon name="info" size={20} className="mt-0.5 flex-none text-primary" />
      <span>
        {shortfallText(t, outlook)}{' '}
        {extra === null ? t('plan.exam.noExtra') : t('plan.exam.extra', { count: extra })}
      </span>
    </p>
  );
}

/** Upcoming exams: is it enough, and how far is each topic. */
export function PlanExams({ data }: { data: PlanData }) {
  const { t, i18n } = useTranslation();
  if (data.exams.length === 0) {
    return (
      <p className="ka-notice">
        <span>
          {t('plan.exam.none')}{' '}
          <Link to="/pruefungen" className="ka-link">
            {t('plan.exam.add')}
          </Link>
        </span>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {data.exams.map((entry) => (
        <li
          key={entry.exam.id}
          className="ka-glass flex flex-col gap-3 p-4"
          data-testid="plan-exam"
        >
          <div>
            <h3 className="text-lg font-semibold">{entry.exam.name}</h3>
            <p className="text-sm text-secondary">
              {formatDate(entry.exam.date, i18n.language, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
              {' · '}
              {t('exams.inDays', { count: entry.outlook.daysToExam })}
            </p>
          </div>
          <ExamStatus entry={entry} data={data} />
          {entry.topics.length > 0 && (
            <details className="ka-disclosure">
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-medium">
                <span className="flex-1">{t('plan.topics', { count: entry.topics.length })}</span>
                <span className="ka-disclosure__chevron">
                  <Icon name="down" size={20} />
                </span>
              </summary>
              <ul className="ka-disclosure__body flex flex-col gap-4 pt-2">
                {entry.topics.map((topic) => {
                  const name =
                    topic.deckId === null
                      ? t('plan.otherCards')
                      : (data.deckNames.get(topic.deckId) ?? '');
                  const percent = Math.round((topic.learned / topic.total) * 100);
                  return (
                    <li key={topic.deckId ?? 'other'} className="flex flex-col gap-1">
                      {topic.deckId === null ? (
                        <span>{name}</span>
                      ) : (
                        <Link
                          to="/decks/$deckId"
                          params={{ deckId: topic.deckId }}
                          className="ka-link self-start"
                        >
                          {name}
                        </Link>
                      )}
                      <Progress
                        label={t('plan.topicProgress', { name })}
                        done={percent}
                        total={100}
                      />
                      <span className="text-sm text-muted">
                        {t('plan.topicNumbers', {
                          learned: topic.learned,
                          total: topic.total,
                          consolidated: topic.consolidated,
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
