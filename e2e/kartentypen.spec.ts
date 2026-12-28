import { expect, test, type Page } from '@playwright/test';
import {
  collectErrors,
  createDeck,
  openNewNote,
  openDetails,
  openMore,
  closeMore,
} from './helpers.js';

/** Saves the open note and waits for the deck page. */
async function saveNote(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByTestId('note-list')).toBeVisible();
}

test('cloze with two gaps makes two cards and each shows the right gap', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Lücken');
  await openNewNote(page, deckId, 'Lückentext');
  await page
    .getByLabel('Text mit Lücken')
    .fill('Das {{c1::Herz}} liegt im {{c2::Mediastinum::Raum}}.');
  await openMore(page);
  await expect(page.getByTestId('card-count')).toHaveText('Erzeugt 2 Karten');
  await closeMore(page);
  await saveNote(page);
  await expect(page.getByTestId('note-list')).toContainText('2 Karten');

  await page.goto(`/study/${deckId}?selection=all`);
  const card = page.getByTestId('study-card');
  const seen: string[] = [];
  for (let i = 0; i < 2; i++) {
    // Exactly one gap is covered; the other one reads as plain text.
    const hidden = card.locator('.cloze-hidden');
    await expect(hidden).toHaveCount(1);
    const which = (await hidden.getAttribute('data-cloze'))!;
    seen.push(which);
    await expect(card).toContainText(which === '1' ? 'Mediastinum' : 'Herz');
    await expect(card).not.toContainText(which === '1' ? 'Herz' : 'Mediastinum');
    await page.keyboard.press('Space');
    await expect(card.locator('.cloze-hidden')).toHaveCount(0);
    await expect(card).toContainText('Herz');
    await expect(card).toContainText('Mediastinum');
    await page.keyboard.press('2');
  }
  expect(seen.sort()).toEqual(['1', '2']);
  expect(errors).toEqual([]);
});

test('cloze with all gaps in one card: every gap opens on its own tap', async ({ page }) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Alle');
  await openNewNote(page, deckId, 'Lückentext');
  await page.getByLabel('Text mit Lücken').fill('{{c1::Vorhof}} und {{c2::Kammer}}');
  await openMore(page);
  await page.getByLabel('Alle Lücken in einer Karte').check();
  await expect(page.getByTestId('card-count')).toHaveText('Erzeugt 1 Karte');
  await closeMore(page);
  await saveNote(page);

  await page.goto(`/study/${deckId}?selection=all`);
  const gaps = page.getByRole('button', { name: /Verdeckte Lücke/ });
  await expect(gaps).toHaveCount(2);
  await gaps.first().click();
  await expect(gaps).toHaveCount(1);
  await expect(page.getByTestId('cloze-all-card')).toContainText('Vorhof');
  // Not revealed yet: the main action is still there, no rating buttons.
  await expect(
    page.getByTestId('study-dock').getByRole('button', { name: 'Aufdecken' }),
  ).toBeVisible();
  await gaps.first().click();
  await expect(gaps).toHaveCount(0);
  await expect(
    page.getByTestId('study-dock').getByRole('button', { name: /Gewusst/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('choice: check, explanation and recommendation, right answer reminds of guessing', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  const deckId = await createDeck(page, 'Auswahl');

  async function createQuestion(question: string, options: string[], explanation: string) {
    await openNewNote(page, deckId, 'Auswahl');
    await page.getByLabel('Frage', { exact: true }).fill(question);
    await page.getByRole('button', { name: 'Option hinzufügen' }).click();
    for (const [i, text] of options.entries()) {
      await page.getByLabel(`Text der Option ${i + 1}`).fill(text);
    }
    // Option 1 is the right one (default). The explanation belongs to it.
    await page.getByLabel('Text der Option 1').click();
    await page.getByLabel('Erklärung der Option 1').fill(explanation);
    await saveNote(page);
  }
  await createQuestion(
    'Wie heißt die Hauptschlagader?',
    ['Aorta', 'Vene', 'Kapillare'],
    'Sie ist die größte Arterie.',
  );
  await createQuestion(
    'Welches Organ pumpt Blut?',
    ['Herz', 'Leber', 'Milz'],
    'Der Muskel im Brustkorb.',
  );

  await page.goto(`/study/${deckId}?selection=all`);
  const card = page.getByTestId('choice-card');
  const pick = (text: string) => card.getByTestId('choice-option').filter({ hasText: text });
  const dock = page.getByTestId('study-dock');
  const hint = page.getByTestId('choice-guess-hint');
  let wrong = 0;
  let right = 0;

  for (let i = 0; i < 2; i++) {
    await expect(card).toBeVisible();
    const aorta = (await card.innerText()).includes('Hauptschlagader');
    // The first question is answered wrongly, the second rightly.
    await pick(aorta ? 'Vene' : 'Herz').click();
    await page.getByRole('button', { name: 'Prüfen' }).click();
    await expect(card.getByTestId('choice-explanation')).toBeVisible();
    await expect(pick(aorta ? 'Aorta' : 'Herz')).toHaveAttribute('data-state', 'right');
    if (aorta) {
      wrong++;
      await expect(pick('Vene')).toHaveAttribute('data-state', 'wrong');
      await expect(hint).toHaveCount(0);
      await expect(dock.getByRole('button', { name: /Nicht gewusst/ })).toHaveAttribute(
        'aria-description',
        'Empfohlen',
      );
      // The app only recommends; the rating is up to the learner.
      await page.keyboard.press('1');
    } else {
      right++;
      await expect(hint).toBeVisible();
      await expect(dock.getByRole('button', { name: /Gewusst/ })).toHaveAttribute(
        'aria-description',
        'Empfohlen',
      );
      await page.keyboard.press('2');
    }
    // The next card, or the session goes on after the first rating.
    if (i === 0) await expect(card).not.toContainText(aorta ? 'Hauptschlagader' : 'Organ');
  }
  expect([wrong, right]).toEqual([1, 1]);
  expect(errors).toEqual([]);
});

test('source: create it, cite it in a card and see the evidence after revealing', async ({
  page,
}) => {
  const errors: string[] = [];
  collectErrors(page, errors);
  await page.goto('/quellen');
  await page.getByRole('button', { name: 'Neue Quelle' }).click();
  const form = page.getByRole('dialog', { name: 'Neue Quelle' });
  await form.getByLabel('Kürzel').fill('LB');
  await form.getByLabel('Titel').fill('Lehrbuch Anatomie');
  await form.getByLabel('Link').fill('example.org/lb.pdf');
  await form.getByLabel('Auflage').fill('3');
  await form.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByRole('list', { name: 'Quellen' })).toContainText('LB');

  const deckId = await createDeck(page, 'Belege');
  await openNewNote(page, deckId, 'Basis');
  await page.getByLabel('Vorderseite', { exact: true }).fill('Wo liegt das Herz?');
  await page.getByLabel('Rückseite', { exact: true }).fill('Im Mediastinum [LB 12]');
  await openDetails(page, 'Belege');
  const slot = page.locator('[data-slot="sources"]');
  await slot.getByLabel('Seite').fill('529');
  await slot.getByRole('button', { name: 'Beleg hinzufügen' }).click();
  await expect(slot.getByRole('list', { name: 'Belege dieser Karte' })).toContainText(
    'LB · S. 529',
  );
  await closeMore(page);
  await saveNote(page);

  await page.goto(`/study/${deckId}?selection=all`);
  await expect(page.getByText('Wo liegt das Herz?')).toBeVisible();
  await expect(page.getByTestId('study-evidence')).toHaveCount(0);
  await page.getByRole('button', { name: 'Aufdecken' }).click();
  await expect(page.getByTestId('study-evidence')).toHaveText('LB S. 529');
  // The inline citation in the text became a citation, too.
  const inline = page.getByTestId('study-back').locator('.beleg');
  await expect(inline).toHaveText('LB 12');
  await expect(inline).toHaveAttribute('title', /Lehrbuch Anatomie/);
  // The source has a link, so both kinds of evidence open it beside the running session.
  await page.context().route('https://example.org/**', (route) => route.fulfill({ body: 'LB' }));
  for (const link of [page.getByTestId('study-evidence').getByRole('link'), inline]) {
    const [opened] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await expect(opened).toHaveURL('https://example.org/lb.pdf');
    await opened.close();
  }
  await expect(page.getByTestId('study-evidence')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the right answer can be ticked while another option is being written', async ({ page }) => {
  const deckId = await createDeck(page, 'Fragen');
  await openNewNote(page, deckId, 'Auswahl');
  // The first row closes and gets lower as soon as the second one is used.
  await page.getByLabel('Text der Option 1').fill('Blüte');
  const second = page.getByRole('checkbox', { name: 'richtig 2' });
  const box = (await second.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(second).toBeChecked();
});
