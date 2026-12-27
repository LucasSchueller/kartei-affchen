import type { ProposalPayload } from '@kartei/connector';
import type { Id } from '@kartei/core';
import { schema, type Db, type Tx } from '@kartei/db';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';

/** Undecided proposals a user can have; more would only pile up. */
export const MAX_OPEN_PROPOSALS = 50;
/** Decided proposals disappear after this time. */
export const KEEP_DECIDED_DAYS = 30;
const LIST_LIMIT = 100;

const table = schema.connectorProposal;
export type ProposalStatus = typeof table.$inferSelect.status;

export interface ProposalSummary {
  id: Id;
  title: string;
  status: ProposalStatus;
  noteCount: number;
  acceptedCount: number | null;
  createdAt: string;
  decidedAt: string | null;
}

const columns = {
  id: table.id,
  title: table.title,
  status: table.status,
  noteCount: table.noteCount,
  acceptedCount: table.acceptedCount,
  createdAt: table.createdAt,
  decidedAt: table.decidedAt,
};

type Row = {
  [K in keyof typeof columns]: (typeof table.$inferSelect)[K];
};

const summary = (r: Row): ProposalSummary => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  decidedAt: r.decidedAt?.toISOString() ?? null,
});

/** Maintenance job over all users; returns how many proposals went. */
export async function purgeDecidedProposals(db: Db): Promise<number> {
  const r = await db.execute<{ n: string }>(
    sql`SELECT connector_purge_decided(${KEEP_DECIDED_DAYS}) AS n`,
  );
  return Number(r.rows[0]?.n ?? 0);
}

/** The functions below run inside `withUser`; row level security keeps users apart. */
export async function listProposals(tx: Tx): Promise<ProposalSummary[]> {
  const rows = await tx
    .select(columns)
    .from(table)
    .orderBy(desc(eq(table.status, 'open')), desc(table.createdAt), asc(table.id))
    .limit(LIST_LIMIT);
  return rows.map(summary);
}

export async function getProposal(
  tx: Tx,
  id: Id,
): Promise<(ProposalSummary & { payload: unknown }) | null> {
  const [row] = await tx
    .select({ ...columns, payload: table.payload })
    .from(table)
    .where(eq(table.id, id));
  return row ? { ...summary(row), payload: row.payload } : null;
}

/** False if too many proposals still wait for a decision. */
export async function addProposal(
  tx: Tx,
  p: { userId: Id; id: Id; title: string; payload: ProposalPayload },
): Promise<boolean> {
  const [open] = await tx.select({ n: count() }).from(table).where(eq(table.status, 'open'));
  if ((open?.n ?? 0) >= MAX_OPEN_PROPOSALS) return false;
  await tx.insert(table).values({ ...p, noteCount: p.payload.notes.length });
  return true;
}

/** The first decision counts; a later one gets `already_decided`. */
export async function decideProposal(
  tx: Tx,
  id: Id,
  decision: { status: 'accepted' | 'rejected'; acceptedCount: number },
): Promise<'ok' | 'not_found' | 'already_decided'> {
  const done = await tx
    .update(table)
    .set({ ...decision, decidedAt: sql`now()` })
    .where(and(eq(table.id, id), eq(table.status, 'open')))
    .returning({ id: table.id });
  if (done.length > 0) return 'ok';
  return (await getProposal(tx, id)) === null ? 'not_found' : 'already_decided';
}
