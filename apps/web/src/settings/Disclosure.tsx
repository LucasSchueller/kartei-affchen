import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, type IconName } from '@kartei/ui';
import { IconTile } from './rows';

/** Row that opens in place: icon, title and what is currently set. */
export function Disclosure({
  icon,
  title,
  summary,
  badge,
  testId,
  openFor,
  children,
}: {
  icon: IconName;
  title: string;
  summary?: string;
  badge?: ReactNode;
  testId?: string;
  /** Every new truthy value opens it, for example the errors of fields inside. */
  openFor?: unknown;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (openFor && ref.current) ref.current.open = true;
  }, [openFor]);
  return (
    <details
      ref={ref}
      className="ka-disclosure"
      data-testid={testId ? `settings-${testId}` : undefined}
    >
      <summary className="flex cursor-pointer items-center gap-3 px-4 py-3">
        <IconTile name={icon} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {title}
            {badge}
          </span>
          {summary && (
            <span
              className="text-sm text-muted"
              data-testid={testId ? `summary-${testId}` : undefined}
            >
              {summary}
            </span>
          )}
        </span>
        <span className="ka-disclosure__chevron">
          <Icon name="down" />
        </span>
      </summary>
      <div className="ka-disclosure__body px-4 pb-2">{children}</div>
    </details>
  );
}
