import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { ChoiceFields } from '@kartei/card-types';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n';
import { StoreProvider } from '../../store/StoreProvider';
import type { RevealDetail } from '../types';
import { choiceView } from './ChoiceView';

const fields = (over: Partial<ChoiceFields> = {}): ChoiceFields => ({
  question: 'Welche Aussage stimmt?',
  kind: 'single',
  negated: false,
  shuffle: false,
  options: [
    { id: 'a', text: 'Alpha', correct: true, explanation: 'Weil A.' },
    { id: 'b', text: 'Beta', correct: false, explanation: 'Weil nicht B.' },
    { id: 'c', text: 'Gamma', correct: false },
  ],
  ...over,
});

/** Plays the study page: the primary button raises the signal, the view reveals via `onReveal`. */
function Harness({ f, onDetail }: { f: ChoiceFields; onDetail: (d?: RevealDetail) => void }) {
  const [signal, setSignal] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const Review = choiceView.Review!;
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
        Prüfen
      </button>
    </>
  );
}

async function renderReview(f: ChoiceFields) {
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

const labels = () => screen.getAllByTestId('choice-option').map((o) => o.textContent ?? '');

describe('choice review', () => {
  it('recommends "pass" for the right single answer and shows the verdict with explanations only after checking', async () => {
    const { onDetail, user } = await renderReview(fields());
    expect(screen.queryByText('Weil A.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Alpha/ }));
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'pass', response: { selected: ['a'] } });
    const options = screen.getAllByTestId('choice-option');
    expect(options[0]).toHaveAttribute('data-state', 'right');
    expect(within(options[0]!).getByText('Richtig')).toBeInTheDocument();
    expect(options[1]).toHaveAttribute('data-state', 'wrong');
    expect(screen.getByText('Weil A.')).toBeInTheDocument();
    expect(screen.getByText('Weil nicht B.')).toBeInTheDocument();
  });

  it('recommends "fail" for a wrong single answer', async () => {
    const wrong = await renderReview(fields());
    await wrong.user.click(screen.getByRole('radio', { name: /Beta/ }));
    await wrong.user.click(screen.getByRole('button', { name: 'Prüfen' }));
    expect(wrong.onDetail).toHaveBeenCalledWith({
      suggested: 'fail',
      response: { selected: ['b'] },
    });
  });

  it('treats a partly right multiple choice as wrong', async () => {
    const f = fields({
      kind: 'multiple',
      options: [
        { id: 'a', text: 'Alpha', correct: true },
        { id: 'b', text: 'Beta', correct: true },
        { id: 'c', text: 'Gamma', correct: false },
      ],
    });
    const { onDetail, user } = await renderReview(f);
    await user.click(screen.getByRole('checkbox', { name: /Alpha/ }));
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { selected: ['a'] } });
  });

  it('checks without a selection and recommends "fail"', async () => {
    const { onDetail, user } = await renderReview(fields());
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail', response: { selected: [] } });
  });

  it('chooses options with digit keys before checking, not after', async () => {
    const f = fields({ kind: 'multiple' });
    const { onDetail, user } = await renderReview(f);
    await user.keyboard('13');
    expect(screen.getByRole('checkbox', { name: /Alpha/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Gamma/ })).toBeChecked();
    await user.keyboard('3');
    expect(screen.getByRole('checkbox', { name: /Gamma/ })).not.toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    await user.keyboard('2');
    expect(screen.getByRole('checkbox', { name: /Beta/ })).not.toBeChecked();
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'pass', response: { selected: ['a'] } });
  });

  it('shows the negation pill and keeps the pinned option in place while shuffling', async () => {
    const f = fields({
      negated: true,
      shuffle: true,
      options: [
        { id: 'a', text: 'A1', correct: true },
        { id: 'b', text: 'B1', correct: false },
        { id: 'c', text: 'C1', correct: false },
        { id: 'd', text: 'D1', correct: false },
        { id: 'e', text: 'Keine der genannten', correct: false, pinned: true },
      ],
    });
    const { user } = await renderReview(f);
    expect(screen.getByTestId('choice-negated')).toHaveTextContent('nicht');
    const before = labels();
    expect(before[4]).toContain('Keine der genannten');
    // Picking and checking re-renders the view; the order must not change.
    await user.click(screen.getByRole('radio', { name: /A1/ }));
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    const after = labels().map((l) => l.replace(/^\d/, ''));
    expect(after[4]).toContain('Keine der genannten');
    expect(after.map((l) => l.slice(0, 2)).sort()).toEqual(['A1', 'B1', 'C1', 'D1', 'Ke']);
    expect(after.map((l) => l.slice(0, 2))).toEqual(
      before.map((l) => l.replace(/^\d/, '').slice(0, 2)),
    );
  });
});

function EditorHarness({ initial }: { initial: ChoiceFields }) {
  const [value, setValue] = useState(initial);
  const Editor = choiceView.Editor;
  return (
    <>
      <Editor fields={value} onChange={setValue} issues={[]} />
      <output data-testid="json">{JSON.stringify(value)}</output>
    </>
  );
}

describe('choice editor', () => {
  async function renderEditor(initial: ChoiceFields) {
    const i18n = await initI18n();
    render(
      <I18nextProvider i18n={i18n}>
        <StoreProvider store={createMemoryStore()}>
          <EditorHarness initial={initial} />
        </StoreProvider>
      </I18nextProvider>,
    );
    return userEvent.setup();
  }
  const current = (): ChoiceFields =>
    JSON.parse(screen.getByTestId('json').textContent ?? '{}') as ChoiceFields;

  it('adds, reorders and removes options and keeps one right option for single choice', async () => {
    const user = await renderEditor(fields());
    await user.click(screen.getByRole('button', { name: 'Option hinzufügen' }));
    expect(current().options.map((o) => o.id)).toEqual(['a', 'b', 'c', 'o4']);
    await user.click(screen.getByRole('button', { name: 'Option 2 nach oben' }));
    expect(current().options.map((o) => o.id)).toEqual(['b', 'a', 'c', 'o4']);
    await user.click(screen.getByRole('button', { name: 'Option 1 entfernen' }));
    expect(current().options.map((o) => o.id)).toEqual(['a', 'c', 'o4']);
    await user.click(screen.getAllByRole('checkbox', { name: /^richtig/ })[1]!);
    expect(current().options.map((o) => o.correct)).toEqual([false, true, false]);
  });

  it('relabels the right box for negated questions and flags pinned options', async () => {
    const user = await renderEditor(fields());
    await user.click(screen.getByRole('checkbox', { name: /Verneinte Frage/ }));
    expect(current().negated).toBe(true);
    expect(screen.getAllByRole('checkbox', { name: /^trifft nicht zu/ })).toHaveLength(3);
    // A fixed place only means something while the options are shuffled.
    expect(screen.queryByRole('checkbox', { name: /^fester Platz/ })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /mischen/ }));
    await user.click(screen.getAllByRole('checkbox', { name: /^fester Platz/ })[2]!);
    expect(current().options[2]).toMatchObject({ id: 'c', pinned: true });
  });
});
