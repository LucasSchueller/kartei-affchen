import type { ReactNode } from 'react';
import { BackLink } from './BackLink';
import { PageTitle } from '../PageTitle';
import { usePageTitle } from '../pageTitle';

/** Frame of a page below the settings: way back, title, one sentence what the page is for. */
export function SettingsShell({
  title,
  intro,
  back,
  actions,
  children,
}: {
  title: string;
  intro?: string;
  /** Way back if the page lies deeper than one level below the settings. */
  back?: ReactNode;
  /** Quiet icons in the line of the title. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <section className="flex flex-col gap-5">
      {back ?? <BackLink />}
      <PageTitle title={title} intro={intro}>
        {actions}
      </PageTitle>
      {children}
    </section>
  );
}
