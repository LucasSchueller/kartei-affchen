import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { IoFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { initI18n } from '../../i18n';
import type { RevealDetail } from '../types';
import { IoReview } from './IoReview';

type Mode = IoFields['mode'];

function fieldsOf(mode: Mode): IoFields {
  return {
    image: { mediaId: 'm', width: 400, height: 300 },
    mode,
    masks: [
      { id: 'a', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2, answer: 'Herz' },
      { id: 'b', shape: 'ellipse', x: 0.5, y: 0.1, w: 0.2, h: 0.2, answer: 'Lunge' },
      {
        id: 'c',
        shape: 'polygon',
        x: 0.1,
        y: 0.6,
        w: 0.3,
        h: 0.3,
        points: [
          [0.1, 0.6],
          [0.4, 0.6],
          [0.25, 0.9],
        ],
        answer: 'Leber',
      },
    ],
  };
}

interface Calls {
  failed: (readonly string[])[];
  reveals: (RevealDetail | undefined)[];
  /** Order of events, to check that marks go out before the reveal. */
  order: string[];
}

/** Stands in for the study page: owns `revealed` and the reveal signal. */
function Harness({
  fields,
  cardKey,
  mode = 'scheduled',
  previous = [],
  calls,
  image = 'blob:img',
}: {
  fields: IoFields;
  cardKey: string;
  mode?: 'scheduled' | 'offSchedule' | 'retryRound';
  previous?: readonly string[];
  calls: Calls;
  image?: string | null;
}) {
  const [revealed, setRevealed] = useState(false);
  const [signal, setSignal] = useState(0);
  return (
    <>
      <IoReview
        fields={fields}
        card={{ key: cardKey, ordinal: 1 }}
        mode={mode}
        revealed={revealed}
        revealSignal={signal}
        onReveal={(d) => {
          calls.reveals.push(d);
          calls.order.push('reveal');
          setRevealed(true);
        }}
        onFailedSubItemsChange={(ids) => {
          calls.failed.push(ids);
          calls.order.push(`failed:${ids.join(',')}`);
        }}
        previousFailedSubItems={previous}
        resolveMedia={() => image ?? undefined}
      />
      <button type="button" onClick={() => setSignal((n) => n + 1)}>
        Alle aufdecken
      </button>
    </>
  );
}

async function setup(props: Omit<Parameters<typeof Harness>[0], 'calls'>) {
  const calls: Calls = { failed: [], reveals: [], order: [] };
  const i18n = await initI18n();
  render(
    <I18nextProvider i18n={i18n}>
      <Harness {...props} calls={calls} />
    </I18nextProvider>,
  );
  return { calls, user: userEvent.setup() };
}

describe('IoReview explore', () => {
  it('opens on tap, marks on the second tap and reports the marks before the reveal', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    expect(screen.getAllByRole('button', { name: /verdeckt$/ })).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Feld 1, verdeckt' }));
    const herz = screen.getByRole('button', { name: 'Herz' });
    expect(herz).toBeInTheDocument();
    expect(screen.queryByTestId('io-mark')).not.toBeInTheDocument();

    await user.click(herz);
    expect(screen.getByRole('button', { name: 'Herz, nicht gewusst' })).toBeInTheDocument();
    expect(screen.getByTestId('io-mark')).toBeInTheDocument();
    expect(calls.failed.at(-1)).toEqual(['a']);
    expect(calls.reveals).toHaveLength(0);

    // The remaining fields via keyboard (Enter), equivalent to tapping.
    screen.getByRole('button', { name: 'Feld 2, verdeckt' }).focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Feld 3, verdeckt' }).focus();
    await user.keyboard(' ');
    expect(calls.reveals).toHaveLength(1);
    expect(calls.order.slice(0, calls.order.indexOf('reveal')).at(-1)).toBe('failed:a');
    // A marked field recommends "again".
    expect(calls.reveals[0]).toEqual({ suggested: 'fail' });
    // Unmarking after the reveal is still possible, reported, and withdraws the recommendation.
    await user.click(screen.getByRole('button', { name: 'Herz, nicht gewusst' }));
    expect(calls.failed.at(-1)).toEqual([]);
    expect(calls.reveals.at(-1)).toBeUndefined();
  });

  it('gives no recommendation when nothing is marked', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    await user.click(screen.getByRole('button', { name: 'Alle aufdecken' }));
    expect(calls.reveals).toEqual([undefined]);
  });

  it('reveals all fields on the primary action', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    await user.click(screen.getByRole('button', { name: 'Feld 2, verdeckt' }));
    await user.click(screen.getByRole('button', { name: 'Alle aufdecken' }));
    expect(calls.reveals).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Herz' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leber' })).toBeInTheDocument();
  });

  it('highlights last time failed fields and a retry round hides only those', async () => {
    const { calls } = await setup({
      fields: fieldsOf('explore'),
      cardKey: 'all',
      previous: ['b'],
    });
    const marked = screen.getByRole('button', {
      name: 'Feld 2, verdeckt, beim letzten Mal nicht gewusst',
    });
    expect(marked).toHaveClass('io-field--previous');
    expect(screen.getByRole('button', { name: 'Feld 1, verdeckt' })).not.toHaveClass(
      'io-field--previous',
    );
    expect(calls.reveals).toHaveLength(0);
  });

  it('opens the fields one after the other with one button', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    await user.click(screen.getByRole('button', { name: 'Feld 2, verdeckt' }));
    const next = screen.getByRole('button', { name: 'Nächstes Feld' });
    await user.click(next);
    expect(screen.getByRole('button', { name: 'Herz' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Feld 3, verdeckt' })).toBeInTheDocument();
    await user.click(next);
    expect(screen.getByRole('button', { name: 'Leber' })).toBeInTheDocument();
    expect(next).toBeDisabled();
    // Opening is no mark.
    expect(calls.failed.at(-1)).toEqual([]);
    expect(calls.reveals).toEqual([undefined]);
  });

  it('keeps what was opened when switching to the large view and back', async () => {
    const { user } = await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    await user.click(screen.getByRole('button', { name: 'Bild groß ansehen' }));
    const dialog = screen.getByRole('dialog', { name: 'Bild in groß' });
    await user.click(within(dialog).getByRole('button', { name: 'Feld 1, verdeckt' }));
    expect(within(dialog).getByRole('button', { name: 'Herz' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Große Ansicht schließen' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Herz' })).toBeInTheDocument();
  });

  it('retry round hides all fields and keeps the earlier errors highlighted', async () => {
    await setup({
      fields: fieldsOf('explore'),
      cardKey: 'all',
      mode: 'retryRound',
      previous: ['b'],
    });
    expect(screen.getAllByRole('button', { name: /verdeckt/ })).toHaveLength(3);
    expect(screen.queryByRole('button', { name: 'Herz' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Feld 2, verdeckt, beim letzten Mal nicht gewusst' }),
    ).toHaveClass('io-field--previous');
  });
});

describe('IoReview guess one', () => {
  it('hides everything but marks the target (all hidden)', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('guessOneHideAll'), cardKey: 's:b' });
    expect(screen.getAllByRole('button', { name: /verdeckt$/ })).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Feld 2, verdeckt' })).toHaveClass(
      'io-field--target',
    );
    // The button for the next field belongs to exploring.
    expect(screen.queryByRole('button', { name: 'Nächstes Feld' })).not.toBeInTheDocument();
    // Other fields do nothing, no marks exist in this mode.
    await user.click(screen.getByRole('button', { name: 'Feld 1, verdeckt' }));
    expect(calls.reveals).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Alle aufdecken' }));
    expect(calls.reveals).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Lunge' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /verdeckt$/ })).toHaveLength(2);
    expect(calls.failed).toEqual([]);
  });

  it('keeps the other fields open when the rest is visible', async () => {
    const { calls, user } = await setup({ fields: fieldsOf('guessOneShowRest'), cardKey: 's:b' });
    expect(screen.getByRole('button', { name: 'Herz' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leber' })).toBeInTheDocument();
    const target = screen.getByRole('button', { name: 'Feld 2, verdeckt' });
    await user.click(target);
    expect(calls.reveals).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Lunge' })).toBeInTheDocument();
  });
});

describe('IoReview without image', () => {
  it('shows the header taken over from Anki above the image', async () => {
    await setup({
      fields: { ...fieldsOf('guessOneHideAll'), header: '**Herz** und Lunge' },
      cardKey: 's:a',
    });
    const header = screen.getByTestId('io-header');
    expect(header).toHaveTextContent('Herz und Lunge');
    expect(header.querySelector('strong')).not.toBeNull();
  });

  it('shows no header block without a header', async () => {
    await setup({ fields: fieldsOf('explore'), cardKey: 'all' });
    expect(screen.queryByTestId('io-header')).toBeNull();
  });

  it('shows a placeholder and keeps the fields usable as a list', async () => {
    const { calls, user } = await setup({
      fields: fieldsOf('explore'),
      cardKey: 'all',
      image: null,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Das Bild fehlt');
    await user.click(screen.getByRole('button', { name: 'Feld 1, verdeckt' }));
    await user.click(screen.getByRole('button', { name: 'Herz' }));
    expect(calls.failed.at(-1)).toEqual(['a']);
    expect(calls.reveals).toHaveLength(0);
  });
});
