import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { ClozeFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { initI18n } from '../../i18n';
import { clozeView } from './ClozeView';

const Review = clozeView.Review!;
const fields: ClozeFields = {
  text: 'ASS hemmt {{c1::COX}}, Heparin aktiviert {{c2::Antithrombin}} und {{c3::Marcumar}} hemmt Faktoren.',
  mode: 'single',
};

function Harness({ reveals }: { reveals: number[] }) {
  const [revealed, setRevealed] = useState(false);
  const [signal, setSignal] = useState(0);
  return (
    <>
      <Review
        fields={fields}
        card={{ key: 'all', ordinal: 1 }}
        mode="scheduled"
        revealed={revealed}
        revealSignal={signal}
        onReveal={() => {
          reveals.push(1);
          setRevealed(true);
        }}
        previousFailedSubItems={[]}
        resolveMedia={() => undefined}
      />
      <button type="button" onClick={() => setSignal((n) => n + 1)}>
        Alles aufdecken
      </button>
    </>
  );
}

async function setup() {
  const reveals: number[] = [];
  render(
    <I18nextProvider i18n={await initI18n()}>
      <Harness reveals={reveals} />
    </I18nextProvider>,
  );
  return { reveals, user: userEvent.setup() };
}

const gaps = () => screen.queryAllByRole('button', { name: /Verdeckte Lücke/ });

describe('ClozeAllReview', () => {
  it('is only used for the all-in-one card', () => {
    expect(clozeView.usesReview?.({ key: 'all', ordinal: 1 })).toBe(true);
    expect(clozeView.usesReview?.({ key: 'c1', ordinal: 1 })).toBe(false);
  });

  it('opens gaps one by one and reveals the card after the last one', async () => {
    const { reveals, user } = await setup();
    expect(gaps()).toHaveLength(3);
    await user.click(gaps()[1]!);
    expect(screen.getByText('Antithrombin')).toBeInTheDocument();
    expect(screen.queryByText('COX')).not.toBeInTheDocument();
    expect(gaps()).toHaveLength(2);
    expect(reveals).toHaveLength(0);
    await user.click(gaps()[0]!);
    await user.click(gaps()[0]!);
    expect(screen.getByText('COX')).toBeInTheDocument();
    expect(screen.getByText('Marcumar')).toBeInTheDocument();
    expect(reveals).toHaveLength(1);
  });

  it('works with Tab and Enter and moves focus to the next gap', async () => {
    const { user } = await setup();
    await user.tab();
    expect(gaps()[0]).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('COX')).toBeInTheDocument();
    expect(gaps()).toHaveLength(2);
    expect(gaps()[0]).toHaveFocus();
    await user.keyboard(' ');
    expect(screen.getByText('Antithrombin')).toBeInTheDocument();
  });

  it('opens all gaps on the primary action', async () => {
    const { reveals, user } = await setup();
    await user.click(gaps()[0]!);
    await user.click(screen.getByRole('button', { name: 'Alles aufdecken' }));
    expect(reveals).toHaveLength(1);
    expect(gaps()).toHaveLength(0);
    expect(screen.getByText('Marcumar')).toBeInTheDocument();
  });
});
