import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { expect } from 'vitest';
/** Test helper: opens "Mehr" in the editor and, if named, one of its closed rows. */
export async function openMore(user: UserEvent, row?: string): Promise<HTMLElement> {
  await screen.findByRole('button', { name: 'Speichern' });
  // While a text is written its tools stand in the place of "Mehr".
  const bar = screen.queryByRole('toolbar', { name: 'Werkzeuge für den Text' });
  if (bar) await user.click(within(bar).getByRole('button', { name: 'Fertig' }));
  await user.click(screen.getByRole('button', { name: /^Mehr\b/ }));
  const sheet = await screen.findByRole('dialog', { name: 'Mehr zu dieser Karte' });
  if (row) await user.click(within(sheet).getByText(row, { selector: 'summary *' }));
  return sheet;
}

/** Test helper: back from "Mehr" to the card. */
export async function closeMore(user: UserEvent): Promise<void> {
  const sheet = screen.getByRole('dialog', { name: 'Mehr zu dieser Karte' });
  await user.click(within(sheet).getByRole('button', { name: 'Fertig' }));
  await waitFor(() => expect(sheet).not.toBeInTheDocument());
}
