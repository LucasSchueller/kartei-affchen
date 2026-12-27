import { expect, test, type Page } from '@playwright/test';
import { collectErrors, createDeck, openNewNote, openDetails, closeMore } from './helpers.js';

/** Creates a basic note through the editor; optionally links it to a note found by search. */
async function addNote(
  page: Page,
  deckId: string,
  front: string,
  back: string,
  link?: { search: string; pick: string; kind: string },
) {
  await openNewNote(page, deckId, 'Basis');
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill(front);
  await page.getByRole('textbox', { name: 'Rückseite' }).fill(back);
  if (link) {
    await openDetails(page, 'Verknüpfungen');
    const editor = page.getByTestId('links-editor');
    await editor.getByText('Neue Verknüpfung').click();
    await editor.getByLabel('Notiz suchen').fill(link.search);
    await editor.getByRole('button', { name: `${link.pick} auswählen` }).click();
    await editor.getByLabel('Art').selectOption({ label: link.kind });
    await editor.getByRole('button', { name: 'Verknüpfung hinzufügen' }).click();
    await closeMore(page);
  }
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText(front);
}

/** Study settings of the deck: all cards in fixed order, linked cards join the failure round. */
async function setDeckOverrides(page: Page, deckId: string) {
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('kartei-affchen');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(new Error('open failed'));
    });
    const tx = db.transaction('decks', 'readwrite');
    const store = tx.objectStore('decks');
    const deck = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result as Record<string, unknown>);
      req.onerror = () => reject(new Error('read failed'));
    });
    store.put({
      ...deck,
      overrides: {
        selection: 'all',
        order: 'fixed',
        resumeInterrupted: false,
        studyLinkedOnFail: true,
      },
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error('write failed'));
    });
    db.close();
  }, deckId);
}

// ADR 0019 section 3: link, back reference, preview, failure round with linked cards.
test('links a note, shows it after revealing, previews it and studies it in the failure round', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);

  const learn = await createDeck(page, 'Notfall');
  const target = await createDeck(page, 'Folgen');
  await addNote(page, target, 'Organversagen', 'Ausfall von Organen');
  await addNote(page, learn, 'Sepsis', 'Systemische Entzündung', {
    search: 'organ',
    pick: 'Organversagen',
    kind: 'Ursache von',
  });
  await setDeckOverrides(page, learn);

  await page.goto(`/study/${learn}?selection=all`);
  await expect(page.getByTestId('study-card')).toContainText('Sepsis');
  // Nothing of the link before revealing.
  await expect(page.getByTestId('links-box')).toHaveCount(0);
  await page.keyboard.press('Space');
  const box = page.getByTestId('links-box');
  await expect(box).toContainText('Ursache von');
  await expect(box).toContainText('Organversagen');

  await box.getByRole('button', { name: /Vorschau: Organversagen/ }).click();
  const preview = page.getByTestId('note-preview');
  await expect(preview.getByTestId('note-preview-front')).toContainText('Organversagen');
  await expect(preview.getByTestId('note-preview-back')).toContainText('Ausfall von Organen');
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);

  // Not known ("Nicht gewusst" = key 1): the linked card of the other deck joins the next round.
  await page.keyboard.press('1');
  await page.getByRole('button', { name: 'Weiter' }).click();
  await expect(page.getByTestId('study-progress')).toContainText('Fehlerrunde 1');
  const seen = new Set<string>();
  for (let i = 0; i < 3 && seen.size < 2; i++) {
    const card = page.getByTestId('study-card');
    const text = (await card.textContent()) ?? '';
    for (const front of ['Sepsis', 'Organversagen']) if (text.includes(front)) seen.add(front);
    if (seen.size === 2) break;
    await page.keyboard.press('Space');
    await page.keyboard.press('2');
    await expect(card).not.toContainText(text.includes('Sepsis') ? 'Sepsis' : 'Organversagen');
  }
  expect([...seen].sort()).toEqual(['Organversagen', 'Sepsis']);

  expect(errors).toEqual([]);
});

test('the deck page lists the notes that link to the deck', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const source = await createDeck(page, 'Quelle');
  const target = await createDeck(page, 'Ziel');
  await openNewNote(page, source, 'Basis');
  await page.getByRole('textbox', { name: 'Vorderseite' }).fill('Verweis');
  await page.getByRole('textbox', { name: 'Rückseite' }).fill('x');
  await openDetails(page, 'Verknüpfungen');
  const editor = page.getByTestId('links-editor');
  await editor.getByText('Neue Verknüpfung').click();
  await editor.getByLabel('Ziel').selectOption({ label: 'Stapel' });
  await editor.getByRole('combobox', { name: /^Stapel/ }).selectOption({ label: 'Ziel' });
  await editor.getByRole('button', { name: 'Verknüpfung hinzufügen' }).click();
  await closeMore(page);
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toContainText('Verweis');

  await page.goto(`/decks/${target}`);
  await expect(page.getByTestId('linked-from')).toContainText('Verweis');
  expect(errors).toEqual([]);
});
