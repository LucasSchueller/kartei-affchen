import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { EditSheet } from './EditSheet';

async function open(changed = false, onDelete?: () => void) {
  const i18n = await initI18n();
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  render(
    <I18nextProvider i18n={i18n}>
      <EditSheet
        title="Quelle"
        changed={changed}
        onDelete={onDelete}
        deleteLabel="Löschen"
        onClose={onClose}
        onSubmit={onSubmit}
      >
        <input aria-label="Name" />
      </EditSheet>
    </I18nextProvider>,
  );
  return { user: userEvent.setup(), onClose, onSubmit };
}

it('closes at once while nothing was changed', async () => {
  const { user, onClose } = await open();
  await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('asks before typed text is lost, and keeps it when staying', async () => {
  const { user, onClose } = await open();
  await user.type(screen.getByLabelText('Name'), 'Neu');
  await user.keyboard('{Escape}');
  expect(screen.getByRole('alertdialog')).toBeVisible();
  expect(onClose).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }));
  expect(screen.getByLabelText('Name')).toHaveValue('Neu');
  await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
  await user.click(screen.getByRole('button', { name: 'Verwerfen' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('asks as well when only something without typing changed', async () => {
  const { user, onClose } = await open(true);
  await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
  expect(screen.getByRole('alertdialog')).toBeVisible();
  expect(onClose).not.toHaveBeenCalled();
});

it('saves with Enter', async () => {
  const { user, onSubmit } = await open();
  await user.type(screen.getByLabelText('Name'), 'Neu{Enter}');
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it('starts in the first field for something new, not when editing', async () => {
  await open();
  expect(screen.getByLabelText('Name')).toHaveFocus();
  cleanup();
  await open(false, () => {});
  expect(screen.getByLabelText('Name')).not.toHaveFocus();
});

it('scrolls to the message of a failed attempt to save, each time', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const i18n = await initI18n();
  function Form() {
    const [failed, setFailed] = useState(false);
    return (
      <EditSheet title="Quelle" onClose={() => {}} onSubmit={() => setFailed(true)}>
        {failed && <p role="alert">Fehlt</p>}
      </EditSheet>
    );
  }
  render(
    <I18nextProvider i18n={i18n}>
      <Form />
    </I18nextProvider>,
  );
  const save = screen.getByRole('button', { name: 'Speichern' });
  await userEvent.click(save);
  expect(scroll).toHaveBeenCalledTimes(1);
  await userEvent.click(save);
  expect(scroll).toHaveBeenCalledTimes(2);
});
