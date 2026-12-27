import { useMemo, useSyncExternalStore } from 'react';
import type { Id } from '@kartei/core';
import { logger } from '../errors/logger';

const KEY = 'kartei.collapsedDecks';
const listeners = new Set<() => void>();
// Kept in memory as well, so the choice also works for this session when storage is blocked.
let current: string | undefined;

function read(): string {
  try {
    return window.localStorage.getItem(KEY) ?? '[]';
  } catch (err) {
    logger.warn('collapsed decks not readable', { err });
    return '[]';
  }
}

function getSnapshot(): string {
  current ??= read();
  return current;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = () => {
    current = read();
    onChange();
  };
  listeners.add(onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

function parse(raw: string): ReadonlySet<Id> {
  try {
    const value: unknown = JSON.parse(raw);
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function setDeckCollapsed(id: Id, collapsed: boolean): void {
  const ids = new Set(parse(getSnapshot()));
  if (ids.has(id) === collapsed) return;
  if (collapsed) ids.add(id);
  else ids.delete(id);
  current = JSON.stringify([...ids]);
  try {
    window.localStorage.setItem(KEY, current);
  } catch (err) {
    logger.warn('collapsed decks not saved', { err });
  }
  for (const listener of listeners) listener();
}

/** Decks whose sub-decks are hidden in the overview; stored on this device only. */
export function useCollapsedDecks(): ReadonlySet<Id> {
  const raw = useSyncExternalStore(subscribe, getSnapshot);
  return useMemo(() => parse(raw), [raw]);
}
