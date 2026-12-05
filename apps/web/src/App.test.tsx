import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { initI18n } from './i18n';

async function renderApp(props: Parameters<typeof App>[0] = {}) {
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <App {...props} />
    </I18nextProvider>,
  );
}

describe('App', () => {
  it('shows title and subtitle', async () => {
    await renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Kartei-Äffchen' })).toBeInTheDocument();
    expect(screen.getByText('Karteikarten lernen, auch ohne Netz.')).toBeInTheDocument();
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
