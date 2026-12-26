import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { renderMarkdown } from '@kartei/content';
import { Icon } from '@kartei/ui';
import { isOutage, type LegalPage as LegalKey } from '../account/api';
import { useAccountContext } from '../account/useAccount';

/** Texts fetched in this session; the page keeps showing them when the network drops. */
const cache = new Map<LegalKey, string | null>();

/** Test hook: forgets the in-memory texts. */
export function clearLegalCache(): void {
  cache.clear();
}

type Loaded =
  { status: 'loading' } | { status: 'offline' } | { status: 'done'; markdown: string | null };

/**
 * Imprint and privacy policy. Always reachable, with or without accounts. The operator writes
 * the text (a file on the server); `null` means none is set yet. Markdown is sanitized by
 * `renderMarkdown`.
 */
export function LegalPage({ page }: { page: LegalKey }) {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [loaded, setLoaded] = useState<Loaded>(() =>
    cache.has(page) ? { status: 'done', markdown: cache.get(page) ?? null } : { status: 'loading' },
  );

  useEffect(() => {
    let live = true;
    void api.legal(page).then((result) => {
      if (!live) return;
      if (result.ok) {
        cache.set(page, result.data.markdown);
        setLoaded({ status: 'done', markdown: result.data.markdown });
      } else if (result.kind === 'network' || isOutage(result)) {
        // Keep an already shown text; otherwise tell calmly that it cannot be loaded now.
        setLoaded((prev) => (prev.status === 'done' ? prev : { status: 'offline' }));
      } else {
        // The server answered without a text (404, accounts off): nothing is set.
        cache.set(page, null);
        setLoaded({ status: 'done', markdown: null });
      }
    });
    return () => {
      live = false;
    };
  }, [api, page]);

  // renderMarkdown sanitizes its output, so injecting it below is safe.
  const html = useMemo(
    () => (loaded.status === 'done' && loaded.markdown ? renderMarkdown(loaded.markdown) : null),
    [loaded],
  );

  return (
    <section className="flex flex-col gap-5">
      <Link to="/einstellungen" className="ka-link inline-flex items-center gap-1 no-underline">
        <Icon name="left" size={18} />
        {t('legal.back')}
      </Link>
      <h2 className="text-2xl font-semibold">{t(`legal.${page}`)}</h2>
      {loaded.status === 'loading' && <p role="status">{t('legal.loading')}</p>}
      {loaded.status === 'offline' && <p className="ka-notice">{t('legal.offline')}</p>}
      {loaded.status === 'done' &&
        (html === null ? (
          <p className="text-muted">{t('legal.missing')}</p>
        ) : (
          <div className="flex flex-col gap-3" dangerouslySetInnerHTML={{ __html: html }} />
        ))}
    </section>
  );
}
