import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { ModalScrim } from '../a11y/ModalScrim';
import { initI18n } from '../i18n';
import { DeckIcon } from './DeckIcon';
import { IconField } from './IconField';

async function renderField(initial = '', deckName = '') {
  const i18n = await initI18n();
  const changed = vi.fn();
  const submitted = vi.fn();
  const outerClosed = vi.fn();
  function Host() {
    const [value, setValue] = useState(initial);
    return (
      <ModalScrim onClose={outerClosed}>
        <form onSubmit={submitted}>
          <IconField
            value={value}
            deckName={deckName}
            onChange={(next) => {
              changed(next);
              setValue(next);
            }}
          />
        </form>
      </ModalScrim>
    );
  }
  render(
    <I18nextProvider i18n={i18n}>
      <Host />
    </I18nextProvider>,
  );
  return { changed, submitted, outerClosed, user: userEvent.setup() };
}

const picker = () => screen.findByRole('dialog', { name: 'Symbol auswählen' });

describe('deck symbol field', () => {
  it('searches in German, selects an icon and draws it', async () => {
    const { user, changed, submitted } = await renderField();
    await user.click(screen.getByRole('button', { name: 'Symbol auswählen' }));
    const dialog = await picker();
    const search = within(dialog).getByRole('searchbox', { name: 'Symbole suchen' });
    expect(search).toHaveFocus();
    await user.type(search, 'Atmung{Enter}');
    const best = await within(dialog).findByRole('region', { name: 'Passende Symbole' });
    // Several packs have a lung, the medical one comes first.
    await user.click(within(best).getAllByRole('button', { name: 'Lunge' })[0]!);
    expect(changed).toHaveBeenCalledWith('hi:lungs');
    expect(submitted).not.toHaveBeenCalled();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.ka-deck-dot svg path')).not.toBeNull());
  });

  it('suggests icons for the deck name and filters by pack', async () => {
    const { user } = await renderField('', 'Pharmakologie');
    await user.click(screen.getByRole('button', { name: 'Symbol auswählen' }));
    const dialog = await picker();
    const row = await within(dialog).findByRole('region', { name: 'Passend zu „Pharmakologie“' });
    expect(within(row).getAllByRole('button').length).toBeGreaterThan(5);
    await user.click(within(dialog).getByRole('tab', { name: 'Emojis' }));
    const tiles = [...dialog.querySelectorAll<HTMLElement>('[data-icon]')];
    expect(tiles.length).toBeGreaterThan(50);
    expect(tiles.every((tile) => tile.dataset.icon!.startsWith('fe:'))).toBe(true);
  });

  it('keeps an old emoji, takes a typed one as text and can remove it', async () => {
    const { user, changed } = await renderField('🫁');
    expect(document.querySelector('.ka-deck-dot')).toHaveTextContent('🫁');
    await user.click(screen.getByRole('button', { name: 'Symbol ändern' }));
    await user.type(await screen.findByRole('searchbox'), '🐒');
    await user.click(await screen.findByRole('button', { name: '„🐒“ als Text verwenden' }));
    expect(changed).toHaveBeenLastCalledWith('🐒');
    await user.click(screen.getByRole('button', { name: 'Symbol entfernen' }));
    expect(changed).toHaveBeenLastCalledWith('');
  });

  it('closes only the picker on Escape', async () => {
    const { user, outerClosed } = await renderField();
    await user.click(screen.getByRole('button', { name: 'Symbol auswählen' }));
    await picker();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(outerClosed).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(outerClosed).toHaveBeenCalledOnce();
  });
});

describe('deck icon', () => {
  it('falls back to the default for a name this version does not know', async () => {
    const { container } = render(<DeckIcon value="ph:not-there-yet" />);
    await waitFor(() => expect(container.querySelector('svg')).not.toBeNull());
    expect(container).not.toHaveTextContent('not-there-yet');
  });
});
