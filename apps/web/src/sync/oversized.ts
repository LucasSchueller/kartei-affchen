import { isTooLargeToSync, type KarteiStore, type Note } from '@kartei/core';

const PAGE = 200;

/** Live notes that are too big for the sync, so they exist on this device only. */
export async function oversizedNotes(store: KarteiStore): Promise<Note[]> {
  const found: Note[] = [];
  let after: string | null = null;
  for (;;) {
    const page: Note[] = await store.exportReader.pageNotes(after, PAGE);
    for (const note of page)
      if (note.deletedAt === null && isTooLargeToSync('notes', note)) found.push(note);
    if (page.length < PAGE) return found;
    after = page[page.length - 1]!.id;
  }
}
