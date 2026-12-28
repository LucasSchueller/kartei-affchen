import { Fragment } from 'react';
import type { Evidence } from './evidence';

/** Evidence in one quiet line; entries with an address open it in a new tab. */
export function EvidenceLine({
  items,
  className,
  'data-testid': testId,
}: {
  items: readonly Evidence[];
  className?: string;
  'data-testid'?: string;
}) {
  return (
    <p className={className} data-testid={testId}>
      {items.map((item, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          {item.href === undefined ? (
            item.label
          ) : (
            <a
              href={item.href}
              title={item.title}
              target="_blank"
              rel="noopener noreferrer"
              className="ka-source-link ka-focusable"
            >
              {item.label}
            </a>
          )}
        </Fragment>
      ))}
    </p>
  );
}
