import { useRef, useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createHash } from 'node:crypto';
import { createMemoryStore } from '@kartei/core/testing';
import type { KarteiStore } from '@kartei/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownPreview } from '../card-types/MarkdownPreview';
import { initI18n } from '../i18n';
import { StoreProvider } from '../store/StoreProvider';
import { MarkdownImageInput } from './MarkdownImageInput';
import type { IngestDeps } from './ingest';

let created: string[];
let revoked: string[];

beforeEach(() => {
  created = [];
  revoked = [];
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:test/${created.length + 1}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => void revoked.push(url));
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function renderWith(store: KarteiStore, ui: React.ReactNode) {
  const i18n = await initI18n();
  return render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={store}>{ui}</StoreProvider>
    </I18nextProvider>,
  );
}

const deps: IngestDeps = {
  digest: (bytes) =>
    Promise.resolve(createHash('sha256').update(new Uint8Array(bytes)).digest('hex')),
  encode: () =>
    Promise.resolve({
      blob: new Blob(['enc'], { type: 'image/webp' }),
      width: 2,
      height: 2,
      originalWidth: 2,
      originalHeight: 2,
    }),
};

describe('MarkdownPreview with media', () => {
  it('shows the image after loading and "Bild fehlt" for an unknown id', async () => {
    const store = createMemoryStore();
    const media = await store.media.put(
      { id: '11111111-1111-4111-8111-111111111111', mime: 'image/webp', hash: 'h' },
      new Blob(['x'], { type: 'image/webp' }),
    );
    await renderWith(
      store,
      <MarkdownPreview source={`![](media:${media.id}) und ![](media:unbekannt)`} />,
    );
    await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
    expect(document.querySelector('img')?.getAttribute('src')).toBe(created[0]);
    await waitFor(() => expect(screen.getByText('Bild fehlt')).toBeInTheDocument());
    expect(document.querySelectorAll('img')).toHaveLength(1);
  });

  it('keeps the URLs while mounted (no revoke before eviction)', async () => {
    const store = createMemoryStore();
    await store.media.put(
      { id: '22222222-2222-4222-8222-222222222222', mime: 'image/webp', hash: 'h' },
      new Blob(['x']),
    );
    const view = await renderWith(
      store,
      <MarkdownPreview source="![](media:22222222-2222-4222-8222-222222222222)" />,
    );
    await waitFor(() => expect(document.querySelector('img')).not.toBeNull());
    view.unmount();
    expect(revoked).toEqual([]);
  });
});

function Harness({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <>
      <textarea
        ref={ref}
        aria-label="feld"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <MarkdownImageInput textareaRef={ref} value={value} onValue={setValue} deps={deps} />
    </>
  );
}

describe('MarkdownImageInput', () => {
  it('inserts the reference at the cursor position', async () => {
    const store = createMemoryStore();
    const user = userEvent.setup();
    await renderWith(store, <Harness start="AB" />);
    const area = screen.getByLabelText<HTMLTextAreaElement>('feld');
    area.focus();
    area.setSelectionRange(1, 1);
    const file = new File(['pixels'], 'a.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('image-file-input'), file);
    await waitFor(() => expect(area.value).toMatch(/^A!\[\]\(media:[0-9a-f-]{36}\)B$/));
    expect(await store.media.list()).toHaveLength(1);
  });

  it('keeps text typed while the image is still being processed', async () => {
    const store = createMemoryStore();
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow: IngestDeps = {
      digest: deps.digest,
      encode: async (...args) => {
        await gate;
        return deps.encode(...args);
      },
    };
    function Slow() {
      const [value, setValue] = useState('AB');
      const ref = useRef<HTMLTextAreaElement>(null);
      return (
        <>
          <textarea
            ref={ref}
            aria-label="feld"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <MarkdownImageInput textareaRef={ref} value={value} onValue={setValue} deps={slow} />
        </>
      );
    }
    await renderWith(store, <Slow />);
    const area = screen.getByLabelText<HTMLTextAreaElement>('feld');
    await user.upload(
      screen.getByTestId('image-file-input'),
      new File(['pixels'], 'a.png', { type: 'image/png' }),
    );
    await user.type(area, 'xyz');
    release();
    await waitFor(() => expect(area.value).toMatch(/^ABxyz!\[\]\(media:[0-9a-f-]{36}\)$/));
  });

  it('shows a rejection text for SVG files', async () => {
    const store = createMemoryStore();
    await renderWith(store, <Harness start="" />);
    const input = screen.getByTestId('image-file-input');
    const svg = new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' });
    // `accept` only filters the file dialog; the check must also hold for dropped or pasted files
    await userEvent.setup({ applyAccept: false }).upload(input, svg);
    expect(await screen.findByRole('alert')).toHaveTextContent('nicht unterstützt');
    expect(await store.media.list()).toHaveLength(0);
  });
});
