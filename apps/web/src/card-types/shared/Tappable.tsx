import type { HTMLAttributes, KeyboardEvent, MouseEvent, ReactNode } from 'react';

export type TappableProps = Omit<HTMLAttributes<HTMLDivElement>, 'onClick' | 'onKeyDown'> & {
  /** `byKeyboard` lets a view move the focus on to the next step. */
  onTap: (byKeyboard: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
};

/**
 * A button that may hold rendered Markdown (block elements are not allowed in `<button>`).
 * Links and buttons inside (glossary, citations) keep their own action.
 */
export function Tappable({ onTap, disabled, children, ...rest }: TappableProps) {
  function own(e: MouseEvent | KeyboardEvent): boolean {
    const hit = (e.target as Element).closest('a, button, [role="button"]');
    return hit === e.currentTarget || hit === null;
  }
  return (
    <div
      {...rest}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      onClick={(e) => {
        // Screen readers activate with a click that has no pointer behind it (detail 0).
        if (!disabled && own(e)) onTap(e.detail === 0);
      }}
      onKeyDown={(e) => {
        if (disabled || !own(e) || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        e.stopPropagation();
        // The focus may move on after a tap; a held key must not tap one part after the other.
        if (!e.repeat) onTap(true);
      }}
    >
      {children}
    </div>
  );
}
