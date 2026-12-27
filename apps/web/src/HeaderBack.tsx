import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, type LinkProps } from '@tanstack/react-router';
import { Icon } from '@kartei/ui';

/** Places in the app header: before the name of the app and at its end; null outside the shell. */
export interface HeaderPlaces {
  back: HTMLElement | null;
  end: HTMLElement | null;
}

const Places = createContext<HeaderPlaces>({ back: null, end: null });

export function HeaderSlots({ places, children }: { places: HeaderPlaces; children: ReactNode }) {
  return <Places.Provider value={places}>{children}</Places.Provider>;
}

/** Shows its content at the end of the app header. */
export function HeaderEnd({ children }: { children: ReactNode }) {
  const { end } = useContext(Places);
  return end && createPortal(children, end);
}

/** Way back of a page: an icon in one line with the name of the app. */
export function HeaderBack({ label, ...target }: LinkProps & { label: string }) {
  const { back: slot } = useContext(Places);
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
