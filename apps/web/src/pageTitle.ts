import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Title of the browser tab: "<page> | <app>". Every page calls this once, usually with its heading.
 * Without a title (name still loading, record not found) only the app name is shown.
 */
export function usePageTitle(title: string | undefined): void {
  const { t } = useTranslation();
  const app = t('app.title');
  const page = title?.trim();
  useEffect(() => {
    document.title = page ? t('app.pageTitle', { page, app }) : app;
    // A page that fails or is left never leaves its title behind.
    return () => {
      document.title = app;
    };
  }, [t, page, app]);
}
