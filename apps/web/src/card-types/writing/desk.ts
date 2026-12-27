import { createContext, useContext, type Dispatch, type SetStateAction } from 'react';

/** What the page of the editor offers to the texts of a card. */
export interface Desk {
  /** Text that is being written; all others look like on the finished card. */
  active: string | null;
  setActive: Dispatch<SetStateAction<string | null>>;
  /** Where the tools of the written text appear. */
  tools: HTMLElement | null;
  /** Where the seldom needed options of the card type appear; null while they are closed. */
  options: HTMLElement | null;
}

/** Missing outside the page (tests, other forms): everything is shown in place then. */
export const DeskContext = createContext<Desk | null>(null);

export const useDesk = (): Desk | null => useContext(DeskContext);
