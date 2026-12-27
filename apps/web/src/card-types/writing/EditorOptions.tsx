import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDesk } from './desk';

/** Seldom needed options of a card type: behind "Mehr" on the page of the editor. */
export function EditorOptions({ children }: { children: ReactNode }) {
  const desk = useDesk();
  const box = <div className="flex flex-col gap-4">{children}</div>;
  if (!desk) return box;
  return desk.options && createPortal(box, desk.options);
}

/** One switch of the options. */
export function OptionSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <span className="min-w-0 flex-1">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="ka-switch"
      />
    </label>
  );
}
