import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { FreeTextFields } from '@kartei/card-types';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n';
import { StoreProvider } from '../../store/StoreProvider';
import type { RevealDetail } from '../types';
import { freeTextView } from './FreeTextView';

// ADR 0019 section 4 (Freitext).
const fields = (over: Partial<FreeTextFields> = {}): FreeTextFields => ({
  prompt: 'Nenne die Hautschichten',
  answer: 'Oberhaut, Lederhaut',
  keywords: ['Oberhaut', 'Lederhaut'],
  extra: '',
  ...over,
});

function Harness({ f, onDetail }: { f: FreeTextFields; onDetail: (d?: RevealDetail) => void }) {
  const [signal, setSignal] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const Review = freeTextView.Review!;
  return (
    <>
      <Review
        fields={f}
        card={{ key: 'q', ordinal: 1 }}
        mode="scheduled"
        revealed={revealed}
        revealSignal={signal}
        onReveal={(d) => {
          onDetail(d);
          setRevealed(true);
        }}
        previousFailedSubItems={[]}
        resolveMedia={() => undefined}
      />
      <button type="button" onClick={() => setSignal((n) => n + 1)}>
        Aufdecken
      </button>
    </>
  );
}

async function renderReview(f: FreeTextFields) {
  const onDetail = vi.fn();
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={createMemoryStore()}>
        <Harness f={f} onDetail={onDetail} />
      </StoreProvider>
    </I18nextProvider>,
  );
  return { onDetail, user: userEvent.setup() };
}

describe('free-text review', () => {
  it('shows the own answer next to the model answer and marks keywords', async () => {
    const { onDetail, user } = await renderReview(fields());
    await user.type(screen.getByLabelText('Deine Antwort'), 'Die OBERHAUT');
    expect(screen.queryByTestId('free-text-model')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(within(screen.getByTestId('free-text-own')).getByText('Die OBERHAUT')).toBeVisible();
    expect(
      within(screen.getByTestId('free-text-model')).getByText('Oberhaut, Lederhaut'),
    ).toBeVisible();
    expect(screen.getByTestId('keyword-found')).toHaveTextContent('Oberhaut');
    expect(screen.getByTestId('keyword-missing')).toHaveTextContent('Lederhaut');
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail' });
  });

  it('recommends pass when all keywords are found and never reports the typed text', async () => {
    const { onDetail, user } = await renderReview(fields());
    await user.type(screen.getByLabelText('Deine Antwort'), 'oberhaut und lederhaut');
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(onDetail).toHaveBeenCalledTimes(1);
    expect(onDetail.mock.calls[0]![0]).toEqual({ suggested: 'pass' });
    expect(onDetail.mock.calls[0]![0]).not.toHaveProperty('response');
  });

  it('gives no recommendation without keywords', async () => {
    const { onDetail, user } = await renderReview(fields({ keywords: [] }));
    await user.type(screen.getByLabelText('Deine Antwort'), 'irgendwas');
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(onDetail).toHaveBeenCalledWith(undefined);
    expect(screen.queryByTestId('keyword-found')).not.toBeInTheDocument();
    expect(screen.getByText('irgendwas')).toBeVisible();
  });
});
