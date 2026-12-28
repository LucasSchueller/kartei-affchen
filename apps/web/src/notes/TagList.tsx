import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { groupTags, isCardKind } from './tags';

/**
 * Tags of a note as small paths, one category per line. The icon and the text line up with the
 * actions of a card (`ka-action`), so both read as one list.
 * What kind of card it is (`Kartenart::Ablauf`) is no topic: it stands beside them as a label.
 */
export function TagList({ tags, className = '' }: { tags: readonly string[]; className?: string }) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  const groups = groupTags(tags);
  const paths = groups.filter((group) => !isCardKind(group));
  const kinds = [...new Set(groups.filter(isCardKind).flatMap((group) => group.names))];
  return (
    <div className={`flex gap-3 text-xs text-muted ${className}`}>
      <span className="flex h-5 w-5 flex-none items-center justify-center">
        <Icon name="tag" size={16} />
      </span>
      {paths.length > 0 && (
        <ul aria-label={t('note.tags')} className="flex min-w-0 flex-1 flex-col gap-0.5">
          {paths.map(({ category, names }) => (
            <li key={category} className="leading-5 break-words">
              {category && `${category} › `}
              <span className="text-secondary">{names.join(', ')}</span>
            </li>
          ))}
        </ul>
      )}
      {kinds.length > 0 && (
        <ul aria-label={t('note.kind')} className="flex flex-none flex-col items-end gap-1">
          {kinds.map((kind) => (
            <li key={kind} title={t('note.kind')} className="ka-pill text-xs">
              {kind}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
