import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { renderMarkdown } from '@kartei/content';
import { Pill } from '@kartei/ui';
import type { Note, Source } from '@kartei/core';
import type { ReviewMode, StudyEntry } from '@kartei/session';
import { logger } from '../errors/logger';
import { logActionError } from '../errors/logAction';
import { useLive } from '../store/useLive';
import { TextFacesReview } from '../card-types/TextFacesReview';
import { useMediaUrls } from '../media/urls';
import { collectMediaIds } from '@kartei/card-types';
import type { RevealDetail } from '../card-types/types';
import { GlossaryLayer } from '../glossary/GlossaryLayer';
import type { ResolvedCard } from './resolveCard';
import { ReviewNeeded } from './ReviewNeeded';
import { LinksBox } from '../links/LinksBox';
import { NoteRefPreview } from '../links/NoteRefPreview';

function evidenceLabel(
  t: TFunction,
  source: Source | undefined,
  ref: { page?: string | undefined; section?: string | undefined },
): string {
  const page = ref.page?.trim();
  const head = source
    ? page
      ? t('study.evidence.withPage', { source: source.short, page })
      : source.short
    : page
      ? t('study.evidence.removedWithPage', { page })
      : t('study.evidence.removed');
  const section = ref.section?.trim();
  return section ? `${head} · ${section}` : head;
}

/** Extra info, evidence and tier: quiet, below the card, only after revealing. */
function AfterReveal({ note }: { note: Note }) {
  const { t } = useTranslation();
  const sources = useLive((s) => s.sources.list(), []);
  const extra = note.extra?.trim() ?? '';
  const html = useMemo(() => (extra ? renderMarkdown(extra) : ''), [extra]);
  const known = sources.status === 'ready' ? sources.value : [];
  const labels = note.sources.map((ref) =>
    evidenceLabel(
      t,
      known.find((s) => s.id === ref.sourceId),
      ref,
    ),
  );
  const showTier = note.tier === 'vertiefung';
  const hasLabels = labels.length !== 0;
  if (!extra && !hasLabels && !showTier) return null;
  return (
    <aside
      aria-label={t('study.extras.label')}
      className="flex flex-col gap-2 text-sm text-muted"
      data-testid="study-extras"
    >
      {extra && (
        // renderMarkdown sanitizes its output (A6), so injecting it is safe here.
        <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
      )}
      {(hasLabels || showTier) && (
        <div className="flex flex-wrap items-center gap-2">
          {showTier && <Pill>{t('study.tier.vertiefung')}</Pill>}
          {hasLabels && <p data-testid="study-evidence">{labels.join(' · ')}</p>}
        </div>
      )}
    </aside>
  );
}

export interface CardStageProps {
  entry: StudyEntry;
  resolved: ResolvedCard;
  mode: ReviewMode;
  revealed: boolean;
  revealSignal: number;
  onReveal: (detail?: RevealDetail) => void;
  onFailedSubItemsChange: (ids: readonly string[]) => void;
  /** Only looking at the card: nothing below it can change data. */
  readOnly?: boolean;
  /** Links lead away from the page, which would lose the input of an open editor. */
  showLinks?: boolean;
}

function CardStageBody({
  entry,
  resolved,
  mode,
  revealed,
  revealSignal,
  onReveal,
  onFailedSubItemsChange,
  readOnly = false,
  showLinks = true,
}: CardStageProps) {
  const { t } = useTranslation();
  const mediaIds = useMemo(
    () => (resolved.kind === 'ok' ? collectMediaIds(resolved.def, resolved.fields) : []),
    [resolved],
  );
  // Object URLs for this card's images, loaded from the local store (offline).
  const { resolve: resolveMedia } = useMediaUrls(mediaIds);
  useEffect(() => {
    // Card content never goes into the log, only the reason.
    if (resolved.kind === 'invalidFields') logActionError('study', resolved.error);
    else if (resolved.kind !== 'ok') logger.warn('card cannot be shown', { reason: resolved.kind });
  }, [resolved]);

  if (resolved.kind !== 'ok') {
    return <p role="alert">{t('study.unsupported')}</p>;
  }
  const { Review, fields, ref, faces } = resolved;
  return (
    <NoteRefPreview className="ka-reading flex flex-col gap-6">
      {Review ? (
        <div className="flex flex-col gap-4" data-testid="study-card">
          <Review
            fields={fields}
            card={ref}
            mode={mode}
            revealed={revealed}
            revealSignal={revealSignal}
            onReveal={onReveal}
            onFailedSubItemsChange={onFailedSubItemsChange}
            previousFailedSubItems={entry.previousFailedSubItems}
            resolveMedia={resolveMedia}
          />
        </div>
      ) : null}
      {!Review && faces && (
        <TextFacesReview faces={faces} revealed={revealed} resolveMedia={resolveMedia} />
      )}
      {revealed && !readOnly && <ReviewNeeded cardId={entry.card.id} />}
      {revealed && <AfterReveal note={entry.note} />}
      {revealed && showLinks && <LinksBox noteId={entry.note.id} />}
    </NoteRefPreview>
  );
}

/** The card of the running session: type view plus the type-independent extras. */
export function CardStage(props: CardStageProps) {
  return (
    <GlossaryLayer settings={props.entry.settings}>
      <CardStageBody {...props} />
    </GlossaryLayer>
  );
}
