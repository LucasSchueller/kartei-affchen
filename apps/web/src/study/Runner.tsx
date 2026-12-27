import type { CSSProperties, ReactNode } from 'react';
import { Banana } from '@kartei/ui';
import { Mascot, useMascotEnabled } from '../theme/mascot';

/** The monkey walks along the progress bar towards the banana at its end. Decoration only. */
export function Runner({
  done,
  total,
  children,
}: {
  done: number;
  total: number;
  /** The progress bar itself. */
  children: ReactNode;
}) {
  const [mascot] = useMascotEnabled();
  if (!mascot) return children;
  const part = total === 0 ? 0 : Math.min(1, done / total);
  return (
    <div className="ka-runner" style={{ '--ka-part': part } as CSSProperties}>
      <span aria-hidden="true" className="ka-runner__track">
        <span className="ka-runner__monkey">
          {/* The key repeats the hop with every step. */}
          <Mascot
            key={done}
            mood="focus"
            size={32}
            {...(done > 0 ? { className: 'ka-aeffchen--step' } : {})}
          />
        </span>
        <Banana size={18} className="ka-runner__goal" />
      </span>
      {children}
    </div>
  );
}
