import { v5 as uuidv5 } from 'uuid';
import type { Id } from '@kartei/core';

/** Fixed namespace for all ids derived from Anki data (ADR 0015); never change. */
export const ANKI_NAMESPACE = '6a2f0d4c-8b1e-5f37-a9c2-4e7d1b0f3a58';

/** Anki's default deck has id 1 in every collection, so it is identified by its name instead. */
export const ANKI_DEFAULT_DECK_ID = 1;

/** External id of a note that maps one to one. */
export const noteExternalId = (guid: string): string => `anki:${guid}`;

/** External id of one template of a note that goes the fallback way (ADR 0015 section 4). */
export const templateExternalId = (guid: string, ord: number): string => `anki:${guid}:t${ord}`;

/** GUIDs our own export derives from a note id (ADR 0021): they lead back to that note. */
const OWN_EXTERNAL_ID = /^anki:ka~([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** GUID of a further part of a note that the export had to split into one note per card. */
const OWN_PART = /^anki:ka~([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})~/;

/** Id of the note this one was split from by our own export, if it was. */
export const splitOriginOf = (externalId: string): Id | undefined => OWN_PART.exec(externalId)?.[1];

/** Local note id from an external id. */
export const noteIdFor = (externalId: string): Id =>
  OWN_EXTERNAL_ID.exec(externalId)?.[1] ?? uuidv5(externalId, ANKI_NAMESPACE);

/** Local deck id of an Anki deck (the default deck and missing parents go by name). */
export const deckIdFor = (ankiDeckId: number): Id =>
  uuidv5(`anki-deck:${ankiDeckId}`, ANKI_NAMESPACE);

/** Local deck id of a deck identified by its full `::` name. */
export const deckIdForName = (fullName: string): Id =>
  uuidv5(`anki-deck-name:${fullName}`, ANKI_NAMESPACE);

/** Local deck id of the optional common parent of all imported root decks. */
export const rootDeckIdFor = (name: string): Id => uuidv5(`anki-root:${name}`, ANKI_NAMESPACE);

/** Review log id: stable per Anki revlog entry and target card. */
export const logIdFor = (revlogId: number, cardId: Id): Id =>
  uuidv5(`anki-revlog:${revlogId}`, cardId);
