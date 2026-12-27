import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { lineWidth, resetPen } from './scratch';
import { ScratchPad } from './ScratchPad';

beforeEach(() => {
  resetPen();
  window.localStorage.clear();
  // jsdom has no canvas; drawing itself is covered by the e2e test.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // jsdom refuses to capture the made-up pointers of these tests; real ones are always active.
  vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function renderPad() {
  const i18n = await initI18n();
  return render(
    <I18nextProvider i18n={i18n}>
      <ScratchPad />
    </I18nextProvider>,
  );
}

function stroke(pointerType: string, pointerId = 1) {
  const canvas = screen.getByTestId('scratch-canvas');
  fireEvent.pointerDown(canvas, { pointerType, pointerId, button: 0, clientX: 5, clientY: 5 });
  fireEvent.pointerMove(canvas, { pointerType, pointerId, clientX: 25, clientY: 25 });
  fireEvent.pointerUp(canvas, { pointerType, pointerId });
}
const strokes = () => screen.getByTestId('scratch-canvas').getAttribute('data-strokes');

describe('scratch pad', () => {
  it('is closed first, remembers the choice and starts empty again', async () => {
    const user = userEvent.setup();
    const first = await renderPad();
    expect(screen.queryByTestId('scratch-canvas')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kritzelblock' }));
    stroke('mouse');
    expect(strokes()).toBe('1');
    first.unmount();
    await renderPad();
    expect(strokes()).toBe('0');
  });

  it('undoes and clears', async () => {
    const user = userEvent.setup();
    await renderPad();
    await user.click(screen.getByRole('button', { name: 'Kritzelblock' }));
    stroke('touch');
    stroke('touch');
    await user.click(screen.getByRole('button', { name: 'Strich zurück' }));
    expect(strokes()).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Leeren' }));
    expect(strokes()).toBe('0');
    expect(screen.getByRole('button', { name: 'Leeren' })).toBeDisabled();
  });

  it('ignores fingers once a pen was used, and drops the palm that came first', async () => {
    const user = userEvent.setup();
    await renderPad();
    await user.click(screen.getByRole('button', { name: 'Kritzelblock' }));
    const canvas = screen.getByTestId('scratch-canvas');
    // The palm rests on the screen, then the pen comes down.
    fireEvent.pointerDown(canvas, { pointerType: 'touch', pointerId: 9, button: 0 });
    stroke('pen', 2);
    expect(strokes()).toBe('1');
    stroke('touch', 3);
    expect(strokes()).toBe('1');
    stroke('pen', 4);
    expect(strokes()).toBe('2');
  });

  it('draws thicker with more pen pressure only', () => {
    expect(lineWidth('pen', 1)).toBeGreaterThan(lineWidth('pen', 0.1));
    expect(lineWidth('mouse', 1)).toBe(lineWidth('mouse', 0.1));
  });
});
