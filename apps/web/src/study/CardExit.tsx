import { Banana, Icon } from '@kartei/ui';
import type { LastStep } from './streak';

/**
 * The previous card leaving the pile, drawn over the next one: known cards fly off with a banana,
 * missed ones slide back under the pile because they return. Shows no card text, takes no input.
 */
export function CardExit({ entrance }: { entrance: LastStep }) {
  if (entrance !== 'known' && entrance !== 'missed') return null;
  return (
    <span aria-hidden="true" className="ka-card-exit" data-kind={entrance} data-testid="card-exit">
      {entrance === 'known' ? <Banana size={72} /> : <Icon name="repeat" size={56} />}
    </span>
  );
}
