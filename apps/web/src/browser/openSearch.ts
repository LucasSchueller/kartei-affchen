import type { useNavigate } from '@tanstack/react-router';
import type { BrowserSearch } from './search';

/** Page the search is opened from: on the page of a deck it starts with the cards of that deck. */
export function searchFrom(path: string): BrowserSearch {
  const deckId = /^\/decks\/([^/]+)\/?$/.exec(path)?.[1];
  return deckId ? { stapel: deckId } : {};
}

export function focusSearch(): void {
  document.querySelector<HTMLElement>('main input[type="search"]')?.focus();
}

/** Opens the card search ready for typing; already there, it only goes to the field. */
export function openSearch(navigate: ReturnType<typeof useNavigate>, path: string): void {
  if (path === '/karten') {
    focusSearch();
    return;
  }
  void navigate({ to: '/karten', search: searchFrom(path) }).then(focusSearch);
}
