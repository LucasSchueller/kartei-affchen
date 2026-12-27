import { createElement, Fragment, useState, type ComponentType } from 'react';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { CardRef } from '@kartei/card-types';
import { createMemoryStore } from '@kartei/core/testing';
import { vi } from 'vitest';
import { initI18n } from '../../i18n';
import { StoreProvider } from '../../store/StoreProvider';
import type { CardTypeView, RevealDetail, ReviewProps } from '../types';

async function mount(Component: ComponentType): Promise<void> {
  const i18n = await initI18n();
  const store = createMemoryStore();
  render(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(StoreProvider, { store, children: createElement(Component) }),
    ),
  );
}

/** Test helper: the review view of a card type with a button standing in for the dock. */
export async function renderReview<F>(
  view: CardTypeView<F>,
  fields: F,
  options: { card?: CardRef; previous?: readonly string[] } = {},
) {
  const onDetail = vi.fn();
  const onFailed = vi.fn();
  const Review = view.Review as ComponentType<ReviewProps<F>>;
  function Harness() {
    const [signal, setSignal] = useState(0);
    const [revealed, setRevealed] = useState(false);
    return createElement(
      Fragment,
      null,
      createElement(Review, {
        fields,
        card: options.card ?? { key: 'q', ordinal: 1 },
        mode: 'scheduled',
        revealed,
        revealSignal: signal,
        onReveal: (d?: RevealDetail) => {
          onDetail(d);
          setRevealed(true);
        },
        onFailedSubItemsChange: onFailed,
        previousFailedSubItems: options.previous ?? [],
        resolveMedia: () => undefined,
      }),
      createElement('button', { type: 'button', onClick: () => setSignal((n) => n + 1) }, 'dock'),
    );
  }
  await mount(Harness);
  return { onDetail, onFailed, user: userEvent.setup() };
}

/** Test helper: the editor of a card type with its own state; `last()` is the latest fields. */
export async function renderEditor<F>(view: CardTypeView<F>, initial: F) {
  let latest = initial;
  const Editor = view.Editor;
  function Harness() {
    const [fields, setFields] = useState(initial);
    latest = fields;
    return createElement(Editor, { fields, onChange: setFields, issues: [] });
  }
  await mount(Harness);
  return { last: () => latest, user: userEvent.setup() };
}
