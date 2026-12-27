import type { ReactNode } from 'react';
import { BackLink } from './BackLink';
import { usePageTitle } from '../pageTitle';

/** Frame of a page below the settings: way back, title, one sentence what the page is for. */
export function SettingsShell({
  title,
  intro,
  back,
  children,
}: {
  title: string;
  intro?: string;
  /** Way back if the page lies deeper than one level below the settings. */
  back?: ReactNode;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <section className="flex flex-col gap-5">
      {back ?? <BackLink />}
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold">{title}</h2>
        {intro && <p className="text-secondary">{intro}</p>}
      </div>
      {children}
    </section>
  );
}
