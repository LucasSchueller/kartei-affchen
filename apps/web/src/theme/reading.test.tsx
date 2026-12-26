import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { initReading } from './reading';
import { ReadingSettings } from './ReadingSettings';

afterEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-text-size');
  document.documentElement.removeAttribute('data-line-spacing');
});

describe('reading settings', () => {
  it('applies the choice to the root element and restores it on the next start', async () => {
    const user = userEvent.setup();
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <ReadingSettings />
      </I18nextProvider>,
    );
    await user.selectOptions(screen.getByLabelText('Schriftgröße'), 'Sehr groß');
    await user.selectOptions(screen.getByLabelText('Zeilenabstand'), 'Weit');
    expect(document.documentElement).toHaveAttribute('data-text-size', 'xlarge');
    expect(document.documentElement).toHaveAttribute('data-line-spacing', 'wide');
    expect(screen.getByTestId('reading-sample')).toHaveClass('ka-reading');

    document.documentElement.removeAttribute('data-text-size');
    initReading();
    expect(document.documentElement).toHaveAttribute('data-text-size', 'xlarge');
  });
});
