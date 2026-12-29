import { screen, within } from '@testing-library/react';
import type { FlowFields } from '@kartei/card-types';
import { describe, expect, it } from 'vitest';
import { renderEditor, renderReview } from '../shared/testHarness';
import { flowView } from './FlowView';

const fields: FlowFields = {
  prompt: 'Die Pflanze welkt',
  boxes: [
    { id: 'start', text: 'Erde prüfen', given: true, color: '#1D4ED8' },
    {
      id: 'frage',
      text: 'Ist sie trocken?',
      next: [
        { to: 'giessen', label: 'ja' },
        { to: 'licht', label: 'nein' },
      ],
    },
    { id: 'giessen', text: 'Gießen', next: [{ to: 'start', label: 'noch welk' }] },
    { id: 'licht', text: 'Heller stellen' },
  ],
};
const all = { key: 'all', ordinal: 1 };
const boxes = () => screen.getAllByTestId('flow-box');

describe('flow review', () => {
  it('turns boxes over one by one, a second tap marks, the last one reveals', async () => {
    const { onDetail, onFailed, user } = await renderReview(flowView, fields, { card: all });
    expect(within(boxes()[0]!).getByText('Erde prüfen')).toBeVisible();
    expect(boxes()[1]).toHaveTextContent('Kasten 2');
    await user.click(boxes()[1]!);
    expect(boxes()[1]).toHaveAttribute('data-state', 'open');
    expect(boxes()[1]).toHaveTextContent('ja weiter mit Kasten 3');
    await user.click(boxes()[1]!);
    expect(onFailed).toHaveBeenLastCalledWith(['frage']);
    // The box that is given can neither be turned nor marked.
    await user.click(boxes()[0]!);
    expect(onFailed).toHaveBeenLastCalledWith(['frage']);
    await user.click(boxes()[2]!);
    expect(boxes()[2]).toHaveTextContent('noch welk: zurück zu Kasten 1');
    expect(onDetail).not.toHaveBeenCalled();
    boxes()[3]!.focus();
    await user.keyboard('{Enter}');
    expect(onDetail).toHaveBeenCalledWith({ suggested: 'fail' });
  });

  it('shows what was missed last time and opens everything from the dock', async () => {
    const { onDetail, user } = await renderReview(flowView, fields, {
      card: all,
      previous: ['licht'],
    });
    expect(boxes()[3]).toHaveTextContent('zuletzt nicht gewusst');
    await user.click(screen.getByRole('button', { name: 'dock' }));
    expect(boxes().map((b) => b.dataset['state'])).toEqual(['given', 'open', 'open', 'open']);
    expect(onDetail).toHaveBeenCalledWith(undefined);
  });
});

describe('flow editor', () => {
  it('adds a branch with a label and drops ways to a removed box', async () => {
    const { last, user } = await renderEditor(flowView, {
      prompt: 'P',
      boxes: [
        { id: 'a', text: 'A' },
        { id: 'b', text: 'B' },
        { id: 'c', text: 'C' },
      ],
    });
    await user.click(screen.getByLabelText('Text von Kasten 1'));
    await user.type(screen.getByLabelText('Beschriftung von Weg 1 aus Kasten 1'), 'ja');
    await user.click(screen.getByRole('button', { name: 'Weiteren Weg aus Kasten 1 hinzufügen' }));
    expect(last().boxes[0]!.next).toEqual([{ to: 'b', label: 'ja' }, { to: 'c' }]);
    await user.click(screen.getByLabelText('Von Anfang an sichtbar'));
    expect(last().boxes[0]!.given).toBe(true);
    await user.click(screen.getByLabelText('Text von Kasten 3'));
    await user.click(screen.getByRole('button', { name: 'Kasten 3 entfernen' }));
    expect(last().boxes[0]!.next).toEqual([{ to: 'b', label: 'ja' }]);
  });

  it('never offers a box twice and goes on to the next box when the only target is removed', async () => {
    const { last, user } = await renderEditor(flowView, {
      prompt: 'P',
      boxes: [
        { id: 'a', text: 'A', next: [{ to: 'c' }] },
        { id: 'b', text: 'B' },
        { id: 'c', text: 'C' },
      ],
    });
    await user.click(screen.getByLabelText('Text von Kasten 1'));
    const add = { name: 'Weiteren Weg aus Kasten 1 hinzufügen' };
    await user.click(screen.getByRole('button', add));
    expect(last().boxes[0]!.next).toEqual([{ to: 'c' }, { to: 'b' }]);
    expect(screen.queryByRole('button', add)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Weg 2 aus Kasten 1 entfernen' }));
    await user.click(screen.getByLabelText('Text von Kasten 3'));
    await user.click(screen.getByRole('button', { name: 'Kasten 3 entfernen' }));
    expect(last().boxes[0]).toEqual({ id: 'a', text: 'A' });
  });
});
