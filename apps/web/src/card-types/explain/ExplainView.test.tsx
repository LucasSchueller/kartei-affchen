import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import type { ExplainFields } from '@kartei/card-types';
import { createMemoryStore } from '@kartei/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n';
import { StoreProvider } from '../../store/StoreProvider';
import { explainView } from './ExplainView';

// ADR 0019 section 4 (Erklärkarte).
const f: ExplainFields = { prompt: 'Erkläre die Atmung', answer: 'Gasaustausch', extra: '' };

function Harness() {
  const [signal, setSignal] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const Review = explainView.Review!;
  return (
    <>
      <Review
        fields={f}
        card={{ key: 'q', ordinal: 1 }}
        mode="scheduled"
        revealed={revealed}
        revealSignal={signal}
        onReveal={() => setRevealed(true)}
        previousFailedSubItems={[]}
        resolveMedia={() => undefined}
      />
      <button type="button" onClick={() => setSignal((n) => n + 1)}>
        Aufdecken
      </button>
    </>
  );
}

async function renderReview() {
  const i18n = await initI18n();
  const view = render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={createMemoryStore()}>
        <Harness />
      </StoreProvider>
    </I18nextProvider>,
  );
  return { view, user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('explain review', () => {
  it('shows no record button without MediaRecorder but still the prompt and model answer', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const { user } = await renderReview();
    expect(screen.getByText('Erkläre laut')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Aufnehmen' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(screen.getByTestId('explain-model')).toHaveTextContent('Gasaustausch');
  });

  it('records in memory, plays back after reveal and releases the URL on leaving', async () => {
    class FakeRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      stream: MediaStream;
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      constructor(stream: MediaStream) {
        this.stream = stream;
      }
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['x']) });
        this.onstop?.();
      }
    }
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    const stream = { getTracks: () => [{ stop: vi.fn() }] };
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
    });
    const create = vi.fn(() => 'blob:rec-1');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const { view, user } = await renderReview();
    await user.click(screen.getByRole('button', { name: 'Aufnehmen' }));
    await user.click(await screen.findByRole('button', { name: 'Aufnahme beenden' }));
    expect(screen.queryByTestId('explain-audio')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(screen.getByTestId('explain-audio')).toHaveAttribute('src', 'blob:rec-1');
    view.unmount();
    expect(revoke).toHaveBeenCalledWith('blob:rec-1');
  });
});
