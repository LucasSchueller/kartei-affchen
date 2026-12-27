import { useMascotEnabled } from './mascot';
import { useSaying, type SayingPool } from './sayings';

/** A short line of the monkey under its picture. */
export function Saying({ pool }: { pool: SayingPool }) {
  const text = useSaying(pool);
  return (
    <p className="ka-saying" data-testid="saying">
      {text}
    </p>
  );
}

/** The same, but only as long as the monkey is there to say it. */
export function MonkeySaying({ pool }: { pool: SayingPool }) {
  const [mascot] = useMascotEnabled();
  return mascot ? <Saying pool={pool} /> : null;
}
