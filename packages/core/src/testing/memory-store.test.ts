import { describeKarteiStoreContract } from './contract.js';
import { createMemoryStore } from './memory-store.js';

describeKarteiStoreContract(() => Promise.resolve(createMemoryStore()), {
  sync: true,
  // the export reader hands out the stored objects: mutating one is a write without stamping
  writeUnstamped: async (store, deck) => {
    const stored = (await store.exportReader.listDecks()).find((d) => d.id === deck.id)!;
    Object.assign(stored, deck);
  },
});
