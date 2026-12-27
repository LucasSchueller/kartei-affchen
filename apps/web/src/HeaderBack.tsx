import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, type LinkProps } from '@tanstack/react-router';
import { Icon } from '@kartei/ui';

/** Place in the app header for the way back of the current page; null outside the shell. */
const Slot = createContext<HTMLElement | null>(null);

export function HeaderBackSlot({
  element,
  children,
}: {
  element: HTMLElement | null;
  children: ReactNode;
}) {
  return <Slot.Provider value={element}>{children}</Slot.Provider>;
}

/** Way back of a page: an icon in one line with the name of the app. */
export function HeaderBack({ label, ...target }: LinkProps & { label: string }) {
  const slot = useContext(Slot);
  const link = (
    <Link
      {...target}
      aria-label={label}
      title={label}
      className="ka-btn ka-btn--glass ka-btn--icon"
    >
      <Icon name="left" />
    </Link>
  );
  return slot ? createPortal(link, slot) : link;
}
