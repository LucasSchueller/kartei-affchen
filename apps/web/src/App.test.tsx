import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { initI18n } from './i18n';
import { beginStudy } from './offline/studyGate';

async function renderApp(props: Parameters<typeof App>[0] = {}) {
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <App {...props} />
    </I18nextProvider>,
  );
}

describe('App', () => {
  it('shows the title', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Kartei-Äffchen' })).toBeInTheDocument();
  });

  it('hides the update prompt by default', async () => {
    await renderApp();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers a manual reload when an update is ready', async () => {
    const onReload = vi.fn();
    await renderApp({ updateReady: true, onReload });
    await userEvent.click(screen.getByRole('button', { name: 'Neu laden' }));
    expect(onReload).toHaveBeenCalledOnce();
  });
});

describe('App update gate', () => {
  it('holds the update prompt back while a study session runs and shows it afterwards', async () => {
    await renderApp({ updateReady: true });
    expect(screen.getByRole('button', { name: 'Neu laden' })).toBeInTheDocument();
    let end = () => {};
    act(() => {
      end = beginStudy();
    });
    expect(screen.queryByRole('button', { name: 'Neu laden' })).not.toBeInTheDocument();
    act(() => end());
    expect(screen.getByRole('button', { name: 'Neu laden' })).toBeInTheDocument();
  });
});
