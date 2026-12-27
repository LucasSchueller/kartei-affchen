import { useEffect, useState } from 'react';
import { motionAllowed } from '../theme/motionAllowed';

const DURATION_MS = 700;

/** Number that runs up once. Screen readers get the final value right away. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (motionAllowed() ? 0 : value));
  useEffect(() => {
    if (!motionAllowed()) {
      setShown(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = () => {
      const part = Math.min(1, Math.max(0, (performance.now() - start) / DURATION_MS));
      setShown(Math.round(value * (1 - (1 - part) ** 3)));
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {shown}
      </span>
      <span className="sr-only">{value}</span>
    </>
  );
}
