import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { EditSheet } from './EditSheet';

/** Shows `sheet` on /quellen, with /start and before it /anfang back in the history. */
async function renderPage(sheet: ReactNode) {
  const i18n = await initI18n();
  window.history.replaceState(null, '', '/anfang');
  const root = createRootRoute();
  const router = createRouter({
    history: createBrowserHistory(),
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: '/anfang', component: () => 'Anfang' }),
      createRoute({ getParentRoute: () => root, path: '/start', component: () => 'Start' }),
      createRoute({ getParentRoute: () => root, path: '/quellen', component: () => sheet }),
    ]),
  });
  await router.load();
  // Not one of the app's own addresses, so not through the typed `navigate`.
  router.history.push('/start');
  await router.load();
  await router.navigate({ to: '/quellen' });
  render(
    <I18nextProvider i18n={i18n}>
      {/* This small tree is not the app's registered router. */}
      <RouterProvider router={router as never} />
    </I18nextProvider>,
  );
  await screen.findByRole('dialog');
}

async function open(changed = false, onDelete?: () => void) {
  const onClose = vi.fn();
  const onSubmit = vi.fn();
  await renderPage(
    <EditSheet
      title="Quelle"
      changed={changed}
      onDelete={onDelete}
      deleteLabel="Löschen"
      onClose={onClose}
      onSubmit={onSubmit}
    >
      <input aria-label="Name" />
    </EditSheet>,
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

it('asks before going back in the history, once, also over its own question', async () => {
  const { user, onClose } = await open();
  await user.type(screen.getByLabelText('Name'), 'Neu');
  await user.keyboard('{Escape}');
  window.history.back();
  await waitFor(() => expect(window.location.pathname).toBe('/start'));
  expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }));
  await waitFor(() => expect(window.location.pathname).toBe('/quellen'));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByLabelText('Name')).toHaveValue('Neu');
  window.history.back();
  await user.click(await screen.findByRole('button', { name: 'Verwerfen' }));
  expect(await screen.findByText('Start')).toBeVisible();
  expect(onClose).not.toHaveBeenCalled();
});

it('keeps asking when someone swipes back again instead of answering', async () => {
  const { user } = await open();
  await user.type(screen.getByLabelText('Name'), 'Neu');
  const backTwice = async () => {
    window.history.back();
    await screen.findByRole('alertdialog');
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe('/anfang'));
    // Lets the router react to the second step.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  };
  await backTwice();
  await user.click(screen.getByRole('button', { name: 'Weiter bearbeiten' }));
  await waitFor(() => expect(window.location.pathname).toBe('/quellen'));
  expect(screen.getByLabelText('Name')).toHaveValue('Neu');
  await backTwice();
  await user.click(screen.getByRole('button', { name: 'Verwerfen' }));
  expect(await screen.findByText('Anfang')).toBeVisible();
});

it('stops asking when someone swipes forward again, and still asks the next time', async () => {
  const { user } = await open();
  await user.type(screen.getByLabelText('Name'), 'Neu');
  window.history.back();
  await screen.findByRole('alertdialog');
  window.history.forward();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(window.location.pathname).toBe('/quellen');
  expect(screen.getByLabelText('Name')).toHaveValue('Neu');
  window.history.back();
  await user.click(await screen.findByRole('button', { name: 'Weiter bearbeiten' }));
  await waitFor(() => expect(window.location.pathname).toBe('/quellen'));
  expect(screen.getByLabelText('Name')).toHaveValue('Neu');
});

it('goes back without an answer when saving finishes while it asks', async () => {
  let saved = () => {};
  function Page() {
    const [shown, setShown] = useState(true);
    saved = () => setShown(false);
    if (!shown) return 'Quellen';
    return (
      <EditSheet title="Quelle" changed busy onClose={() => {}} onSubmit={() => {}}>
        <input aria-label="Name" />
      </EditSheet>
    );
  }
  await renderPage(<Page />);
  window.history.back();
  expect(await screen.findByRole('alertdialog')).toBeVisible();
  act(() => saved());
  expect(await screen.findByText('Start')).toBeVisible();
});

it('scrolls to the message of a failed attempt to save, each time', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  function Form() {
    const [failed, setFailed] = useState(false);
    return (
      <EditSheet title="Quelle" onClose={() => {}} onSubmit={() => setFailed(true)}>
        {failed && <p role="alert">Fehlt</p>}
      </EditSheet>
    );
  }
  await renderPage(<Form />);
  const save = screen.getByRole('button', { name: 'Speichern' });
  await userEvent.click(save);
  expect(scroll).toHaveBeenCalledTimes(1);
  await userEvent.click(save);
  expect(scroll).toHaveBeenCalledTimes(2);
});
