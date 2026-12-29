import { useEffect, useState } from 'react';

/** How long an enlarged answer stays: about two seconds, long texts a little longer. */
function spotlightMs(answer: string): number {
  return Math.min(5000, 2000 + Math.max(0, answer.length - 40) * 40);
}

/** The part of a picture whose answer is shown larger; it covers others, so it leaves by itself. */
export function useSpotlight(answerOf: (id: string) => string) {
  const [spotlight, setSpotlight] = useState<string | null>(null);
  const answer = spotlight === null ? '' : answerOf(spotlight);
  useEffect(() => {
    if (spotlight === null) return;
    const id = window.setTimeout(() => setSpotlight(null), spotlightMs(answer));
    return () => window.clearTimeout(id);
  }, [spotlight, answer]);
  return [spotlight, setSpotlight] as const;
}
