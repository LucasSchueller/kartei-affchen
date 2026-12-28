import type { ReactNode } from 'react';
import { Icon, type IconName } from '@kartei/ui';

/** Head of a page: title, its actions as quiet icons in the same line, one sentence below. */
export function PageTitle({
  title,
  intro,
  children,
}: {
  title: ReactNode;
  intro?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center gap-1">
        <h2 className="min-w-0 flex-1 text-2xl font-semibold break-words">{title}</h2>
        {children}
      </div>
      {intro && <p className="text-secondary">{intro}</p>}
    </div>
  );
}

/** Action next to a title or in a row: only an icon, the name is read out and shown on hover. */
export function QuietAction({
  icon,
  label,
  size = 20,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  size?: 16 | 20 | 24;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="ka-btn ka-btn--quiet ka-btn--icon"
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
