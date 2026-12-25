import { useTranslation } from 'react-i18next';
import type { Id } from '@kartei/core';
import { useOptionalRouter } from './optionalRouter';

/** Way from the link box to the neighbourhood of this note; only inside the app router. */
export function GraphEntry({ noteId }: { noteId: Id }) {
  const { t } = useTranslation();
  const router = useOptionalRouter();
  if (!router) return null;
  return (
    <a
      className="ka-link text-sm"
      href={`/verknuepfungen?notiz=${encodeURIComponent(noteId)}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void router.navigate({ to: '/verknuepfungen', search: { notiz: noteId } });
      }}
    >
      {t('links.graph.open')}
    </a>
  );
}
