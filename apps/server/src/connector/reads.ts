import { noteText, subtreeIds, type CardRow, type LogRow, type StateRow } from '@kartei/connector';
import type { CardTypeRegistry } from '@kartei/card-types';
import { DEFAULT_USER_SETTINGS, DeckSchema, type Deck, type Id } from '@kartei/core';
import type { Tx } from '@kartei/db';
import type { StatsContext } from '@kartei/stats';
import { SETTINGS_RECORD_ID } from '@kartei/sync-protocol';
import { sql, type SQL } from 'drizzle-orm';

// Read-only queries over the synced records (ADR 0026). They run inside `withUser`, so row level
// security limits them to the signed-in user. Fields are picked in SQL: whole records and logs
// would cost far more memory than the few values the summaries need.

/** Longest window any summary looks at, plus a day for time zones. */
const LOG_DAYS = 91;
/** More answers than anyone gives in that time; keeps the memory of one request bounded. */
const MAX_LOGS = 60_000;

const LIVE = sql`deleted_since IS NULL AND NOT purged`;

export async function readDecks(tx: Tx): Promise<Deck[]> {
  const res = await tx.execute<{ data: unknown }>(
    sql`SELECT data FROM sync_record WHERE tbl = 'decks' AND ${LIVE}`,
  );
  return res.rows.flatMap((r) => {
    const deck = DeckSchema.safeParse(r.data);
    return deck.success ? [deck.data] : [];
  });
}

/** SQL list of ids; callers never pass an empty one. */
const idList = (ids: Iterable<Id>): SQL =>
  sql`(${sql.join(
    [...ids].map((id) => sql`${id}`),
    sql`, `,
  )})`;

/** Decks a request is about: one with everything below it, or all. Null if unknown. */
export function selectDecks(decks: readonly Deck[], deckId: Id | undefined): Set<Id> | null {
  if (deckId === undefined) return new Set(decks.map((d) => d.id));
  const ids = subtreeIds(decks, deckId);
  return ids.size === 0 ? null : ids;
}

export async function countNotes(tx: Tx): Promise<Map<Id, number>> {
  const res = await tx.execute<{ deck: string; n: number }>(sql`
    SELECT data->>'deckId' AS deck, count(*)::int AS n FROM sync_record
    WHERE tbl = 'notes' AND ${LIVE} GROUP BY 1`);
  return new Map(res.rows.map((r) => [r.deck, r.n]));
}

export interface NoteView {
  id: Id;
  deckId: Id;
  type: string;
  tags: string[];
  front: string;
  back: string;
}

interface NoteRow extends Record<string, unknown> {
  id: string;
  deck: string;
  type: string;
  tags: unknown;
  fields: unknown;
}

/** Without the private annotation, sources and media: only what the card itself asks. */
function toView(row: NoteRow, registry: CardTypeRegistry): NoteView | null {
  const text = noteText(registry, row);
  if (!text) return null;
  const tags = Array.isArray(row.tags) ? row.tags.filter((t) => typeof t === 'string') : [];
  return { id: row.id, deckId: row.deck, type: row.type, tags, ...text };
}

const NOTE_COLUMNS = sql`id, data->>'deckId' AS deck, data->>'type' AS type, data->'tags' AS tags, data->'fields' AS fields`;

export async function searchNotes(
  tx: Tx,
  registry: CardTypeRegistry,
  o: { query: string | undefined; deckIds: ReadonlySet<Id>; limit: number; offset: number },
): Promise<{ notes: NoteView[]; more: boolean }> {
  if (o.deckIds.size === 0) return { notes: [], more: false };
  const pattern = o.query === undefined ? null : `%${o.query.replace(/[\\%_]/g, '\\$&')}%`;
  // Only values are searched, never field names or the private annotation.
  const matches =
    pattern === null
      ? sql`true`
      : sql`(EXISTS (SELECT 1 FROM jsonb_path_query(data->'fields', 'strict $.**') AS v
               WHERE jsonb_typeof(v) = 'string' AND v #>> '{}' ILIKE ${pattern})
             OR (data->'tags')::text ILIKE ${pattern})`;
  const res = await tx.execute<NoteRow>(sql`
    SELECT ${NOTE_COLUMNS} FROM sync_record
    WHERE tbl = 'notes' AND ${LIVE} AND data->>'deckId' IN ${idList(o.deckIds)} AND ${matches}
    ORDER BY data->>'updatedAt' DESC, id
    LIMIT ${o.limit + 1} OFFSET ${o.offset}`);
  const rows = res.rows.slice(0, o.limit);
  return {
    notes: rows.flatMap((r) => toView(r, registry) ?? []),
    more: res.rows.length > o.limit,
  };
}

/** Notes of the given cards, by card id. */
export async function notesOfCards(
  tx: Tx,
  registry: CardTypeRegistry,
  cardIds: readonly Id[],
): Promise<Map<Id, NoteView>> {
  if (cardIds.length === 0) return new Map();
  const res = await tx.execute<NoteRow & { card: string }>(sql`
    WITH c AS (SELECT id AS card, lower(data->>'noteId') AS note FROM sync_record
               WHERE tbl = 'cards' AND id::text IN ${idList(cardIds)})
    SELECT c.card, ${NOTE_COLUMNS} FROM c JOIN sync_record ON tbl = 'notes' AND id::text = c.note`);
  const out = new Map<Id, NoteView>();
  for (const row of res.rows) {
    const view = toView(row, registry);
    if (view) out.set(row.card, view);
  }
  return out;
}

export async function readCards(tx: Tx, deckIds: ReadonlySet<Id>): Promise<CardRow[]> {
  if (deckIds.size === 0) return [];
  const res = await tx.execute<{ id: string; deck: string; tier: string; suspended: boolean }>(sql`
    WITH n AS (SELECT id::text AS id, data->>'deckId' AS deck, data->>'tier' AS tier
               FROM sync_record WHERE tbl = 'notes' AND ${LIVE}
                 AND data->>'deckId' IN ${idList(deckIds)}),
         c AS (SELECT id, lower(data->>'noteId') AS note,
                      coalesce(data->>'suspended' = 'true', false) AS suspended
               FROM sync_record WHERE tbl = 'cards' AND ${LIVE})
    SELECT c.id, n.deck, n.tier, c.suspended FROM c JOIN n ON n.id = c.note`);
  return res.rows.map((r) => ({
    id: r.id,
    deckId: r.deck,
    tier: r.tier === 'vertiefung' ? 'vertiefung' : 'kern',
    suspended: r.suspended,
  }));
}

interface RawLog extends Record<string, unknown> {
  id: string;
  card_id: string;
  at: string;
  rating: number;
  kind: string;
  undoes: string | null;
  mode: string;
  counted: boolean;
  state_before: number;
}

export async function readLogs(tx: Tx, now: Date): Promise<LogRow[]> {
  const since = new Date(now.getTime() - LOG_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const res = await tx.execute<RawLog>(sql`
    SELECT id, card_id, data->>'at' AS at, (data->>'rating')::int AS rating,
           coalesce(data->>'kind', 'review') AS kind, data->>'undoes' AS undoes,
           data->>'mode' AS mode, coalesce(data->>'countedForFsrs' = 'true', false) AS counted,
           coalesce((data->'fsrsBefore'->>'state')::int, 0) AS state_before
    FROM sync_review_log WHERE data->>'at' >= ${since}
    ORDER BY data->>'at' DESC LIMIT ${MAX_LOGS}`);
  return res.rows.map((r) => ({
    id: r.id,
    cardId: r.card_id,
    at: r.at,
    rating: r.rating as LogRow['rating'],
    kind: r.kind,
    undoes: r.undoes,
    mode: r.mode as LogRow['mode'],
    countedForFsrs: r.counted,
    stateBefore: r.state_before,
  }));
}

/**
 * State after the last answer of every card. The schedule itself stays on the devices
 * (`LOCAL_ONLY_FIELDS`), but every log carries the result, so the newest one that was not undone
 * tells the same.
 */
export async function readStates(tx: Tx): Promise<StateRow[]> {
  const res = await tx.execute<{
    card_id: string;
    state: number;
    stability: number;
    lapses: number;
    due: string;
  }>(sql`
    WITH undone AS (SELECT lower(data->>'undoes') AS id FROM sync_review_log
                    WHERE data->>'kind' = 'undo')
    SELECT DISTINCT ON (card_id) card_id,
           (data->'fsrsAfter'->>'state')::int AS state,
           (data->'fsrsAfter'->>'stability')::float8 AS stability,
           (data->'fsrsAfter'->>'lapses')::int AS lapses,
           data->'fsrsAfter'->>'due' AS due
    FROM sync_review_log
    WHERE coalesce(data->>'kind', 'review') = 'review'
      AND id::text NOT IN (SELECT id FROM undone WHERE id IS NOT NULL)
    ORDER BY card_id, data->>'at' DESC, id DESC`);
  return res.rows.map((r) => ({
    cardId: r.card_id,
    state: r.state,
    stability: r.stability,
    lapses: r.lapses,
    due: r.due,
  }));
}

const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || tz === '') return false;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0) !== '';
  } catch {
    // An unknown zone name throws; the caller then takes the next best source.
    return false;
  }
};

/** Study-day frame of the user: settings, else the zone of the device that answered last. */
export async function readContext(tx: Tx, now: Date): Promise<StatsContext> {
  const settings = await tx.execute<{ tz: string | null; hour: string | null }>(sql`
    SELECT data->>'timezone' AS tz, data->>'dayStartHour' AS hour FROM sync_record
    WHERE tbl = 'settings' AND id = ${SETTINGS_RECORD_ID}`);
  const row = settings.rows[0];
  let timezone: string | null = isTimeZone(row?.tz) ? row.tz : null;
  if (timezone === null) {
    const last = await tx.execute<{ tz: string | null }>(sql`
      SELECT data->'scheduler'->>'timezone' AS tz FROM sync_review_log
      WHERE data->'scheduler' ? 'timezone' ORDER BY server_seq DESC LIMIT 1`);
    const tz = last.rows[0]?.tz;
    timezone = isTimeZone(tz) ? tz : 'UTC';
  }
  const hour = Number(row?.hour ?? DEFAULT_USER_SETTINGS.dayStartHour);
  return {
    now: now.toISOString(),
    timezone,
    dayStartHour:
      Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : DEFAULT_USER_SETTINGS.dayStartHour,
  };
}
