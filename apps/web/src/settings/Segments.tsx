import { useId, type ReactNode } from 'react';

export interface SegmentOption {
  value: string;
  label: string;
  /** Picture of the choice above its label (decorative). */
  visual?: ReactNode;
}

/** One choice out of a few, all visible at once. Radio buttons underneath, so arrow keys work. */
export function Segments({
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  label: string;
  options: readonly SegmentOption[];
  value: string;
  onChange: (value: string) => void;
  /** Id of the text that explains the choice. */
  describedBy?: string | undefined;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
      className="ka-segments"
    >
      {options.map((o) => (
        <label key={o.value} className="ka-segment">
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            onChange={() => onChange(o.value)}
          />
          {o.visual}
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}
