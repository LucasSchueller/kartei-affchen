import { Activity } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useDrawing } from './packs';

const ICON = { pack: 'hi', name: 'poison' } as const;

function Probe({ id }: { id: string }) {
  const state = useDrawing(ICON);
  return <p data-testid={id}>{typeof state === 'string' ? state : 'drawn'}</p>;
}

it('an icon shows although its file arrived between its render and its effect', async () => {
  // The same element each time, so showing it runs its effect without rendering it again.
  const late = <Probe id="late" />;
  // Effects of a hidden Activity wait, so the file is there before the effect of "late" runs.
  const view = (mode: 'hidden' | 'visible') => (
    <>
      <Probe id="first" />
      <Activity mode={mode}>{late}</Activity>
    </>
  );
  const { rerender } = render(view('hidden'));
  expect(screen.getByTestId('late').textContent).toBe('loading');
  await waitFor(() => expect(screen.getByTestId('first').textContent).toBe('drawn'));
  await act(async () => {
    rerender(view('visible'));
    await Promise.resolve();
  });
  await waitFor(() => expect(screen.getByTestId('late').textContent).toBe('drawn'));
});
