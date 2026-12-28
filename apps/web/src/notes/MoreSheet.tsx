import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { SourceRef, Tier } from '@kartei/core';
import { Sheet } from '../a11y/Sheet';
import { LinksEditor } from '../links/LinksEditor';
import type { LinkDraft } from '../links/draft';
import { Disclosure } from '../settings/Disclosure';
import { SourceRefsEditor } from '../sources/SourceRefsEditor';
import { parseTags, tagText } from './tags';

/** Everything a note has besides the texts on its card. */
export interface NoteDetails {
  tags: string;
  tier: Tier;
  extra: string;
  annotation: string;
  refs: SourceRef[];
}

export interface MoreSheetProps {
  details: NoteDetails;
  onDetails: (change: Partial<NoteDetails>) => void;
  noteId: string | undefined;
  /** Undefined while the stored links could not be read. */
  links: LinkDraft[] | undefined;
  onLinks: (links: LinkDraft[]) => void;
  /** Number of cards the note makes; undefined while its fields are not valid. */
  cards: number | undefined;
  /** Gets the place for the options of the card type. */
  optionsRef: (element: HTMLElement | null) => void;
  onPreview: () => void;
  onClose: () => void;
}

/** "Mehr": the options of the card type and all details that do not stand on the card. */
export function MoreSheet({
  details,
  onDetails,
  noteId,
  links,
  onLinks,
  cards,
  optionsRef,
  onPreview,
  onClose,
}: MoreSheetProps) {
  const { t } = useTranslation();
  const { tags, tier, extra, annotation, refs } = details;
  const none = t('note.detail.none');
  const text = (name: 'extra' | 'annotation'): ReactNode => {
    return (
      <label className="flex flex-col gap-1">
        {t(`note.${name}`)}
        <textarea
          rows={2}
          value={details[name]}
          onChange={(e) => onDetails({ [name]: e.target.value })}
          className="ka-input"
        />
      </label>
    );
  };
  return (
    <Sheet title={t('note.more.title')} closeLabel={t('note.more.done')} onClose={onClose}>
      <div ref={optionsRef} className="ka-type-options" />
      <div className="ka-list ka-sheet__rows">
        <Disclosure
          icon="sliders"
          title={t('note.detail.tags')}
          summary={[
            parseTags(tags).map(tagText).join(', ') || t('note.detail.noTags'),
            t(`note.tier_${tier}`),
          ].join(' · ')}
        >
          <div className="flex flex-col gap-3 pb-2">
            <label className="flex flex-col gap-1">
              {t('note.tags')}
              <input
                value={tags}
                onChange={(e) => onDetails({ tags: e.target.value })}
                placeholder={t('note.tagsHint')}
                className="ka-input"
              />
            </label>
            <label className="flex flex-col gap-1">
              {t('note.tier')}
              <select
                value={tier}
                onChange={(e) => onDetails({ tier: e.target.value as Tier })}
                className="ka-input"
              >
                <option value="kern">{t('note.tierKern')}</option>
                <option value="vertiefung">{t('note.tierVertiefung')}</option>
              </select>
            </label>
          </div>
        </Disclosure>
        <Disclosure
          icon="info"
          title={t('note.detail.extra')}
          summary={
            [extra, annotation]
              .map((value) => value.trim().split('\n')[0])
              .filter(Boolean)
              .join(' · ') || none
          }
        >
          <div className="flex flex-col gap-3 pb-2">
            {text('extra')}
            {text('annotation')}
          </div>
        </Disclosure>
        <Disclosure
          icon="bookOpen"
          title={t('note.sources.title')}
          summary={refs.length > 0 ? t('note.detail.sources', { count: refs.length }) : none}
        >
          <div className="pb-2">
            <SourceRefsEditor value={refs} onChange={(next) => onDetails({ refs: next })} />
          </div>
        </Disclosure>
        {links && (
          <Disclosure
            icon="link"
            title={t('links.title')}
            summary={links.length > 0 ? t('note.detail.links', { count: links.length }) : none}
          >
            <div className="pb-2">
              <LinksEditor noteId={noteId} value={links} onChange={onLinks} />
            </div>
          </Disclosure>
        )}
      </div>
      <div className="flex items-center gap-3">
        <p className="flex-1 text-sm text-muted" data-testid="card-count">
          {cards !== undefined && t('note.generates', { count: cards })}
        </p>
        <button type="button" onClick={onPreview} className="ka-btn ka-btn--secondary">
          <Icon name="eye" size={16} />
          {t('note.preview.open')}
        </button>
      </div>
    </Sheet>
  );
}
