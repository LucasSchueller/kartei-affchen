import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import type { Id } from '@kartei/core';
import { tagText } from '../notes/tags';
import { useLive } from '../store/useLive';
import { loadLinkItems, type LinkItem } from './data';
import { GraphEntry } from './GraphEntry';
import { kindLabel } from './kinds';
import { useOpenNotePreview } from './NoteRefPreview';

function Row({ item, custom }: { item: LinkItem; custom: Parameters<typeof kindLabel>[2] }) {
  const { t } = useTranslation();
  const open = useOpenNotePreview();
  const label = kindLabel(t, item.kind, custom, item.direction === 'in');
  const { target } = item;
  let title: string;
  let sub: string | undefined;
  if (target.type === 'note') {
    title = target.title ?? t('note.noSummary');
    sub = target.deckName ? t('links.inDeck', { deck: target.deckName }) : undefined;
  } else if (target.type === 'deck') {
    title = t('links.targetDeck', { name: target.deckName });
  } else {
    title = t('links.targetTag', { tag: tagText(target.tag) });
  }
  const body = (
    <>
      <span className="text-sm text-muted">{label}</span>
      <span className="font-medium">{title}</span>
      {sub && <span className="text-sm text-muted">{sub}</span>}
      {item.note && <span className="text-sm text-secondary">{item.note}</span>}
    </>
  );
  if (target.type !== 'note') {
    return <li className="flex flex-col px-4 py-3">{body}</li>;
  }
  return (
    <li>
      <button
        type="button"
        aria-label={t('links.openPreview', { title })}
        onClick={() => open(target.noteId)}
        className="ka-row text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">{body}</span>
        <Icon name="chevron" />
      </button>
    </li>
  );
}

/**
 * Links and back references of the shown note, after revealing (ADR 0019 section 3). Renders
 * nothing while there are none. Must sit inside a `NoteRefPreview`.
 */
export function LinksBox({ noteId }: { noteId: Id }) {
  const { t } = useTranslation();
  const live = useLive(
    async (s) => ({
      items: await loadLinkItems(s, noteId),
      custom: (await s.settings.getUser()).linkKinds,
    }),
    [noteId],
  );
  if (live.status !== 'ready' || live.value.items.length === 0) return null;
  const { items, custom } = live.value;
  return (
    <aside aria-label={t('links.boxLabel')} className="flex flex-col gap-2" data-testid="links-box">
      <h3 className="text-sm font-medium text-muted">{t('links.title')}</h3>
      <ul className="ka-card ka-list">
        {items.map((item) => (
          <Row key={`${item.direction}-${item.id}`} item={item} custom={custom} />
        ))}
      </ul>
      <GraphEntry noteId={noteId} />
    </aside>
  );
}
