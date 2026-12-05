import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import {
  imageOcclusionType,
  ioFieldsSchema,
  type FieldIssue,
  type IoFields,
} from '@kartei/card-types';
import type { Media } from '@kartei/core';
import { createMemoryStore } from '@kartei/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { initI18n } from '../../i18n';
import { StoreProvider } from '../../store/StoreProvider';
import { imageOcclusionEditorView } from './ioEditorView';

// Konva needs a real canvas; here the canvas is replaced by buttons that report the same gestures.
vi.mock('./editor/IoCanvas', () => ({
  IoCanvas: (p: {
    masks: readonly { id: string; shape: string; x: number; w: number }[];
    selected: readonly string[];
    tool: string;
    onDraw: (
      shape: 'rect' | 'ellipse',
      box: { x: number; y: number; w: number; h: number },
    ) => void;
    onSelect: (ids: string[]) => void;
    onTransform: (id: string, box: { x: number; y: number; w: number; h: number }) => void;
  }) => (
    <div>
      <span data-testid="tool">{p.tool}</span>
      <span data-testid="masks">
        {p.masks.map((m) => `${m.shape}@${m.x.toFixed(2)}`).join(',')}
      </span>
      <button
        type="button"
        onClick={() => p.onDraw(p.tool as 'rect', { x: 0.1, y: 0.2, w: 0.3, h: 0.2 })}
      >
        draw
      </button>
      <button type="button" onClick={() => p.onSelect(p.masks.slice(0, 1).map((m) => m.id))}>
        pick first
      </button>
      <button
        type="button"
        onClick={() => p.onTransform(p.selected[0] ?? '', { x: 0.5, y: 0.2, w: 0.3, h: 0.2 })}
      >
        move selected
      </button>
    </div>
  ),
}));

vi.mock('../../media/ImageInput', () => ({
  ImageInput: ({ onImage }: { onImage: (media: Media) => void }) => (
    <button
      type="button"
      onClick={() =>
        onImage({ id: 'm-1', width: 400, height: 300, mime: 'image/webp', hash: 'h' } as Media)
      }
    >
      choose image
    </button>
  ),
}));

const Editor = imageOcclusionEditorView.Editor;

function Host({
  initial,
  onFields,
  issues = [],
}: {
  initial: IoFields;
  onFields: (f: IoFields) => void;
  issues?: FieldIssue[];
}) {
  const [fields, setFields] = useState(initial);
  return (
    <Editor
      fields={fields}
      issues={issues}
      onChange={(f) => {
        setFields(f);
        onFields(f);
      }}
    />
  );
}

async function setup(initial: IoFields, issues: FieldIssue[] = []) {
  const i18n = await initI18n();
  const seen: IoFields[] = [];
  render(
    <I18nextProvider i18n={i18n}>
      <StoreProvider store={createMemoryStore()}>
        <Host initial={initial} issues={issues} onFields={(f) => seen.push(f)} />
      </StoreProvider>
    </I18nextProvider>,
  );
  return { seen, user: userEvent.setup(), last: () => seen[seen.length - 1] as IoFields };
}

describe('image occlusion editor', () => {
  it('tells the user why saving is blocked when no image is chosen', async () => {
    const fields = imageOcclusionType.emptyFields();
    await setup(fields, imageOcclusionType.validate(fields));
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map((a) => a.textContent).join(' ')).not.toMatch(/note\.validation/);
    expect(alerts.length).toBeGreaterThan(0);
  });

  it('builds valid fields: image, rectangle, ellipse, move, answer, delete', async () => {
    const { user, last } = await setup(imageOcclusionType.emptyFields());
    expect(
      await screen.findByText('Wähle zuerst ein Bild, dann zeichnest du die Felder darauf.'),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'choose image' }));
    expect(last().image).toEqual({ mediaId: 'm-1', width: 400, height: 300 });

    await user.click(screen.getByRole('button', { name: 'Rechteck' }));
    await user.click(screen.getByRole('button', { name: 'draw' }));
    await user.click(screen.getByRole('button', { name: 'Ellipse' }));
    await user.click(screen.getByRole('button', { name: 'draw' }));
    expect(last().masks.map((m) => m.shape)).toEqual(['rect', 'ellipse']);

    await user.click(screen.getByRole('button', { name: 'Auswählen' }));
    await user.click(screen.getByRole('button', { name: 'pick first' }));
    await user.click(screen.getByRole('button', { name: 'move selected' }));
    expect(last().masks[0]?.x).toBeCloseTo(0.5);

    await user.type(screen.getByLabelText('Antwort'), 'Aorta');
    expect(last().masks[0]?.answer).toBe('Aorta');

    expect(imageOcclusionType.validate(last())).toEqual([]);
    expect(() => ioFieldsSchema.parse(last())).not.toThrow();

    await user.click(screen.getByRole('button', { name: 'Feld löschen' }));
    expect(last().masks.map((m) => m.shape)).toEqual(['ellipse']);
  });

  it('keeps the masks when the image is replaced and warns when the mode of an existing note changes', async () => {
    const existing: IoFields = {
      image: { mediaId: 'old', width: 100, height: 100 },
      mode: 'explore',
      masks: [{ id: 'a', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
    };
    const { user, last } = await setup(existing);
    await user.click(await screen.findByRole('button', { name: 'choose image' }));
    expect(last().image.mediaId).toBe('m-1');
    expect(last().masks).toEqual(existing.masks);

    expect(screen.queryByRole('status')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Lernmodus'), 'guessOneHideAll');
    expect(screen.getByRole('status')).toHaveTextContent('ändern sich die Karten');
  });
});
