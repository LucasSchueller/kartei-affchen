import type { Id } from '@kartei/core';

const PREFIX = 'note:';

/** `list` value of the study page that studies the cards of a single note. */
export const noteList = (noteId: Id): string => `${PREFIX}${noteId}`;

/** The note of such a list, undefined for every other list. */
export const noteOfList = (list: string | undefined): Id | undefined =>
  list?.startsWith(PREFIX) ? list.slice(PREFIX.length) : undefined;
