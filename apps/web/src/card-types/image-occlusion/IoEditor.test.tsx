import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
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
    onSelect: (ids: string[], additive: boolean) => void;
    onTransform: (id: string, box: { x: number; y: number; w: number; h: number }) => void;
    onPolygonPoint: (point: [number, number]) => void;
    onPolygonClose: () => void;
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
      <button
        type="button"
        onClick={() =>
          p.onSelect(
            p.masks.slice(0, 1).map((m) => m.id),
            false,
          )
        }
      >
        pick first
      </button>
      <button
        type="button"
        onClick={() =>
          p.onSelect(
            p.masks.slice(0, 2).map((m) => m.id),
            false,
          )
        }
      >
        pick two
      </button>
      <button type="button" onClick={() => p.onPolygonPoint([Math.random() * 0.5, 0.3])}>
        tap point
      </button>
      <button type="button" onClick={() => p.onPolygonClose()}>
        tap first point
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

  it('draws a polygon with taps, groups two fields and keeps the card keys stable', async () => {
    const existing: IoFields = {
      image: { mediaId: 'old', width: 100, height: 100 },
      mode: 'guessOneHideAll',
      masks: [
        { id: 'a', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
        { id: 'b', shape: 'rect', x: 0.5, y: 0.1, w: 0.2, h: 0.2 },
      ],
    };
    const { user, last } = await setup(existing);
    const keys = (f: IoFields): string[] => imageOcclusionType.generateCards(f).map((c) => c.key);
    const before = keys(existing);
    expect(before).toEqual(['s:a', 's:b']);

    await user.click(await screen.findByRole('button', { name: 'Vieleck' }));
    expect(screen.getByTestId('tool')).toHaveTextContent('polygon');
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'tap point' }));
    await user.click(screen.getByRole('button', { name: 'tap first point' }));
    const polygon = last().masks[2];
    expect(polygon?.shape).toBe('polygon');
    expect(polygon?.points).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Auswählen' }));
    await user.click(screen.getByRole('button', { name: 'pick two' }));
    await user.click(screen.getByRole('button', { name: 'Felder gruppieren' }));
    const grouped = last();
    expect(grouped.masks[0]?.group).toBeTruthy();
    expect(grouped.masks[0]?.group).toBe(grouped.masks[1]?.group);
    expect(keys(grouped)).toHaveLength(2);
    expect(keys(grouped)).toContain(`s:${polygon?.id}`);

    await user.click(screen.getByRole('button', { name: 'Gruppe lösen' }));
    expect(last().masks.every((m) => m.group === undefined)).toBe(true);
    expect(keys(last())).toEqual([...before, `s:${polygon?.id}`]);
  });

  it('sets colour and opacity per field and as the default of the note', async () => {
    const existing: IoFields = {
      image: { mediaId: 'old', width: 100, height: 100 },
      mode: 'explore',
      masks: [{ id: 'a', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
    };
    const { user, last } = await setup(existing);
    await user.click(await screen.findByRole('button', { name: 'pick first' }));
    fireEvent.change(screen.getAllByLabelText('Deckkraft')[0] as HTMLElement, {
      target: { value: '0.3' },
    });
    expect(last().masks[0]?.opacity).toBeCloseTo(0.3);
    await user.click(screen.getByRole('button', { name: 'Standard verwenden' }));
    expect(last().masks[0]).not.toHaveProperty('opacity');

    fireEvent.change(screen.getAllByLabelText('Farbe').at(-1) as HTMLElement, {
      target: { value: '#00ff00' },
    });
    expect(last().style?.color).toBe('#00ff00');
  });

  it('previews the card like in study and keeps the editor state', async () => {
    const existing: IoFields = {
      image: { mediaId: 'old', width: 100, height: 100 },
      mode: 'explore',
      masks: [{ id: 'a', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.2, answer: 'Aorta' }],
    };
    const { user } = await setup(existing);
    await user.click(await screen.findByRole('button', { name: 'Wie beim Lernen' }));
    expect(screen.queryByTestId('tool')).toBeNull();
    expect(screen.getByRole('button', { name: /Feld 1, verdeckt/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Aufdecken' }));
    expect(screen.getByRole('button', { name: /Aorta/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Wie beim Lernen' }));
    expect(screen.getByTestId('masks')).toHaveTextContent('rect@0.10');
  });
});
