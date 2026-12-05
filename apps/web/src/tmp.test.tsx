import { render, screen, waitFor } from '@testing-library/react';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { expect, it } from 'vitest';
import { StoreProvider } from './store/StoreProvider';
import { useLive } from './store/useLive';

function Probe({ noteId, mode }: { noteId: string; mode: string }) {
  const live = useLive(
    async (s) => {
      if (mode === 'one') return s.cards.listByNotes([noteId]);
      if (mode === 'notesThenCards') {
        const ns0 = await s.notes.listByDecks(['x']);
        void ns0;
        return s.cards.listByNotes([noteId]);
      }
      if (mode === 'decksThenCards') {
        await s.decks.list();
        return s.cards.listByNotes([noteId]);
      }
      if (mode === 'twice') {
        await s.cards.listByNotes(['x']);
        return s.cards.listByNotes([noteId]);
      }
      if (mode === 'getThenGetThen') {
        await s.notes.get('x');
        await s.decks.get('y');
        return s.cards.listByNotes([noteId]);
      }
      if (mode === 'notesChain') {
        const ns1 = await s.notes.get(noteId);
        return s.cards.listByNotes(ns1 ? [ns1.id] : []);
      }
      const decks = await s.decks.list();
      const ns = await s.notes.listByDecks(decks.map((d) => d.id));
      return s.cards.listByNotes(ns.map((n) => n.id));
    },
    [noteId, mode],
  );
  return (
    <p data-testid="out">
      {live.status === 'ready' ? live.value.map((c) => c.position).join() : '-'}
    </p>
  );
}

for (const mode of [
  'twice',
  'getThenGetThen',
  'one',
  'notesThenCards',
  'decksThenCards',
  'notesChain',
  'chain',
]) {
  it('probe ' + mode, async () => {
    useIndexedDbGlobals(new IDBFactory(), IDBKeyRange);
    const s = await openDexieStore();
    const d = await s.decks.create({ parentId: null, name: 'x' });
    const n = await s.notes.create(
      {
        deckId: d.id,
        type: 'basic',
        typeVersion: 1,
        fields: {},
        tags: [],
        tier: 'kern',
        sources: [],
      },
      [{ ordinal: 1, key: 'f' }],
    );
    render(
      <StoreProvider store={s}>
        <Probe noteId={n.note.id} mode={mode} />
      </StoreProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0'));
    await s.cards.update(n.cards[0]!.id, { position: 'a0Z' });
    await waitFor(() => expect(screen.getByTestId('out')).toHaveTextContent('a0Z'));
  });
}
