import { useTranslation } from 'react-i18next';
import { groupTags } from './tags';

/** Tags of a note: the category in quiet letters, its tags as pills behind it. */
export function TagList({ tags, className = '' }: { tags: readonly string[]; className?: string }) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  return (
    <ul
      aria-label={t('note.tags')}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}
    >
      {groupTags(tags).map(({ category, names }) => (
        <li key={category} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
          {category && <span className="text-xs text-muted">{category}</span>}
          {names.map((name, i) => (
            <span key={i} className="ka-pill text-xs">
              {name}
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}
