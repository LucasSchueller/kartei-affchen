import { useId, type ReactNode } from 'react';
import { ModalScrim } from './ModalScrim';

/** Dialog that comes up from the bottom on phones and sits in the middle on larger screens. */
export function Sheet({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <ModalScrim onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className="ka-dialog ka-sheet">
        <div className="flex items-center gap-3">
          <h3 id={id} className="flex-1 text-lg font-semibold">
            {title}
          </h3>
          <button type="button" onClick={onClose} className="ka-btn ka-btn--secondary">
            {closeLabel}
          </button>
        </div>
        {children}
      </div>
    </ModalScrim>
  );
}
