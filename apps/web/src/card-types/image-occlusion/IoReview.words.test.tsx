import { render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import type { IoFields } from '@kartei/card-types';
import { expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n';
import { IoReview } from './IoReview';

// Every box shows its own writing, except the one of field "d".
vi.mock('./looks', () => ({
  useLooks: (fields: IoFields) => ({
    ready: true,
    looks: new Map(fields.masks.map((m) => [m.id, { writing: m.id !== 'd' }])),
  }),
}));

const box = { shape: 'rect', y: 0.1, w: 0.1, h: 0.1 } as const;
const fields: IoFields = {
  image: { mediaId: 'm', width: 400, height: 300 },
  mode: 'explore',
  masks: [
    { ...box, id: 'a', x: 0.1, answer: 'Defibrillation', group: 'g' },
    { ...box, id: 'b', x: 0.3, answer: 'Beatmung', group: 'g' },
    { ...box, id: 'c', x: 0.5 },
    { ...box, id: 'd', x: 0.7, answer: 'steht im Bild' },
  ],
};

it('lists every entered answer the picture does not show, also each one of a group', async () => {
  const i18n = await initI18n();
  const view = (signal: number) => (
    <I18nextProvider i18n={i18n}>
      <IoReview
        fields={fields}
        card={{ key: 'all', ordinal: 1 }}
        mode="scheduled"
        revealed={false}
        revealSignal={signal}
        onReveal={() => undefined}
        previousFailedSubItems={[]}
        resolveMedia={() => 'blob:img'}
      />
    </I18nextProvider>
  );
  const { rerender } = render(view(0));
  expect(screen.queryByTestId('io-words')).not.toBeInTheDocument();
  rerender(view(1));
  const items = screen.getAllByRole('listitem').map((li) => li.textContent);
  expect(items).toEqual(['Defibrillation', 'Beatmung']);
});
