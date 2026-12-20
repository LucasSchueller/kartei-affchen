import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { ControllerState, SessionController } from '@kartei/session';
import { describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { PomodoroBreak } from './PomodoroBreak';

type BreakState = Extract<ControllerState, { status: 'break' }>;

const state = {
  status: 'break',
  endsAt: new Date(Date.now() + 60_000).toISOString(),
  saveError: null,
} as unknown as BreakState;
const controller = {
  getTimer: () => ({ lengthMs: 60_000 }),
  skipBreak: () => Promise.resolve(),
  extendBreak: () => Promise.resolve(),
} as unknown as SessionController;

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Pause starten
      </button>
      {open && (
        <>
          <PomodoroBreak state={state} controller={controller} />
          <button type="button" onClick={() => setOpen(false)}>
            Außerhalb
          </button>
        </>
      )}
    </>
  );
}

describe('PomodoroBreak dialog', () => {
  it('is modal, takes focus, traps Tab and gives focus back when it closes', async () => {
    const i18n = await initI18n();
    const user = userEvent.setup();
    render(
      <I18nextProvider i18n={i18n}>
        <Harness />
      </I18nextProvider>,
    );
    const trigger = screen.getByRole('button', { name: 'Pause starten' });
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Zeit für eine Pause' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
    await user.tab({ shift: true });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('returns focus to the previously focused element on unmount', async () => {
    const i18n = await initI18n();
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <button type="button">Davor</button>
      </I18nextProvider>,
    );
    const before = screen.getByRole('button', { name: 'Davor' });
    before.focus();
    rerender(
      <I18nextProvider i18n={i18n}>
        <button type="button">Davor</button>
        <PomodoroBreak state={state} controller={controller} />
      </I18nextProvider>,
    );
    await screen.findByRole('dialog');
    expect(before).not.toHaveFocus();
    rerender(
      <I18nextProvider i18n={i18n}>
        <button type="button">Davor</button>
      </I18nextProvider>,
    );
    await waitFor(() => expect(before).toHaveFocus());
  });
});
