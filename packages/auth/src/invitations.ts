import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { newId } from '@kartei/core';
import { schema, type Db } from '@kartei/db';

export const INVITATION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type InvitationStatus = 'open' | 'used' | 'expired' | 'revoked';

export interface InvitationView {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  status: InvitationStatus;
}

export type InvitationProblem = 'invitation_invalid' | 'invitation_expired' | 'invitation_used';

type Row = typeof schema.authInvitation.$inferSelect;

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** The link users open: the token sits in the fragment, so no proxy log or server sees it. */
export const invitationLink = (baseUrl: string, token: string): string =>
  `${baseUrl.replace(/\/+$/, '')}/einladung#t=${token}`;

export interface InvitationStore {
  list(): Promise<InvitationView[]>;
  /** `taken` when an account or an open invitation for the address exists. */
  create(
    email: string,
    createdBy: string | null,
  ): Promise<{ invitation: InvitationView; token: string } | 'taken'>;
  /**
   * New token and 7 new days for an unused, unrevoked invitation. Revoked invitations stay
   * revoked; `taken` when an account or another open invitation for the address exists.
   */
  renew(
    id: string,
  ): Promise<
    { invitation: InvitationView; token: string } | 'used' | 'revoked' | 'taken' | 'not_found'
  >;
  revoke(id: string): Promise<boolean>;
  check(token: string): Promise<{ email: string; expiresAt: string } | InvitationProblem>;
  /** Like `check`, but returns the id (for the Google flow cookie); nothing is consumed. */
  peek(token: string): Promise<{ id: string; email: string } | InvitationProblem>;
  /** Marks the invitation used; exactly one of several concurrent callers wins. */
  claim(token: string): Promise<{ id: string; email: string } | InvitationProblem>;
  /** Like `claim`, for an invitation id (Google flow); `null` if it is no longer open. */
  claimById(id: string): Promise<{ id: string; email: string } | null>;
  /** The open invitation with this id, or null (used, revoked, expired, unknown). */
  openById(id: string): Promise<{ id: string; email: string } | null>;
  /** Undoes `claim` after the account could not be created. */
  release(id: string): Promise<void>;
  complete(id: string, userId: string): Promise<void>;
}

// 32 random bytes are 43 base64url characters; anything much longer is not ours.
const plausible = (token: string): boolean => token.length > 0 && token.length <= 256;

export function createInvitationStore(o: { db: Db; now: () => Date }): InvitationStore {
  const { db } = o;

  const statusOf = (r: Row): InvitationStatus => {
    if (r.usedAt) return 'used';
    if (r.revokedAt) return 'revoked';
    return r.expiresAt.getTime() <= o.now().getTime() ? 'expired' : 'open';
  };
  const view = (r: Row): InvitationView => ({
    id: r.id,
    email: r.email,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    usedAt: r.usedAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    status: statusOf(r),
  });
  const problemOf = (r: Row | undefined): InvitationProblem => {
    if (!r || r.revokedAt) return 'invitation_invalid';
    if (r.usedAt) return 'invitation_used';
    return 'invitation_expired';
  };
  const byToken = async (token: string): Promise<Row | undefined> => {
    if (!plausible(token)) return undefined;
    const [row] = await db
      .select()
      .from(schema.authInvitation)
      .where(eq(schema.authInvitation.tokenHash, hashToken(token)));
    return row;
  };
  const newToken = (): string => randomBytes(32).toString('base64url');
  const expiry = (): Date => new Date(o.now().getTime() + INVITATION_DAYS * DAY_MS);

  return {
    async list() {
      const rows = await db
        .select()
        .from(schema.authInvitation)
        .orderBy(desc(schema.authInvitation.createdAt));
      return rows.map(view);
    },

    create(email, createdBy) {
      return db.transaction(async (tx) => {
        // Serialises concurrent invitations for one address.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`invitation:${email}`}))`);
        const [account] = await tx
          .select({ id: schema.authUser.id })
          .from(schema.authUser)
          .where(eq(schema.authUser.email, email));
        if (account) return 'taken' as const;
        const open = await tx
          .select({ id: schema.authInvitation.id })
          .from(schema.authInvitation)
          .where(
            and(
              eq(schema.authInvitation.email, email),
              isNull(schema.authInvitation.usedAt),
              isNull(schema.authInvitation.revokedAt),
              gt(schema.authInvitation.expiresAt, o.now()),
            ),
          );
        if (open.length > 0) return 'taken' as const;
        const token = newToken();
        const [row] = await tx
          .insert(schema.authInvitation)
          .values({
            id: newId(),
            email,
            tokenHash: hashToken(token),
            createdBy,
            createdAt: o.now(),
            expiresAt: expiry(),
          })
          .returning();
        if (!row) throw new Error('invitation insert returned no row');
        return { invitation: view(row), token };
      });
    },

    renew(id) {
      return db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(schema.authInvitation)
          .where(eq(schema.authInvitation.id, id));
        if (!current) return 'not_found' as const;
        // Same lock as `create`, so renewing cannot race with a new invitation for the address.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${`invitation:${current.email}`}))`,
        );
        const [row] = await tx
          .select()
          .from(schema.authInvitation)
          .where(eq(schema.authInvitation.id, id));
        if (!row) return 'not_found' as const;
        if (row.usedAt) return 'used' as const;
        if (row.revokedAt) return 'revoked' as const;
        const [account] = await tx
          .select({ id: schema.authUser.id })
          .from(schema.authUser)
          .where(eq(schema.authUser.email, row.email));
        if (account) return 'taken' as const;
        const others = await tx
          .select({ id: schema.authInvitation.id })
          .from(schema.authInvitation)
          .where(
            and(
              eq(schema.authInvitation.email, row.email),
              ne(schema.authInvitation.id, id),
              isNull(schema.authInvitation.usedAt),
              isNull(schema.authInvitation.revokedAt),
              gt(schema.authInvitation.expiresAt, o.now()),
            ),
          );
        if (others.length > 0) return 'taken' as const;
        const token = newToken();
        const [updated] = await tx
          .update(schema.authInvitation)
          .set({ tokenHash: hashToken(token), expiresAt: expiry() })
          .where(eq(schema.authInvitation.id, id))
          .returning();
        if (!updated) return 'not_found' as const;
        return { invitation: view(updated), token };
      });
    },

    async revoke(id) {
      const rows = await db
        .update(schema.authInvitation)
        .set({ revokedAt: o.now() })
        .where(
          and(
            eq(schema.authInvitation.id, id),
            isNull(schema.authInvitation.usedAt),
            isNull(schema.authInvitation.revokedAt),
          ),
        )
        .returning({ id: schema.authInvitation.id });
      return rows.length > 0;
    },

    async check(token) {
      const row = await byToken(token);
      if (!row || row.usedAt || row.revokedAt || row.expiresAt.getTime() <= o.now().getTime()) {
        return problemOf(row);
      }
      return { email: row.email, expiresAt: row.expiresAt.toISOString() };
    },

    async peek(token) {
      const row = await byToken(token);
      if (!row || row.usedAt || row.revokedAt || row.expiresAt.getTime() <= o.now().getTime()) {
        return problemOf(row);
      }
      return { id: row.id, email: row.email };
    },

    async claim(token) {
      if (!plausible(token)) return 'invitation_invalid';
      const [won] = await db
        .update(schema.authInvitation)
        .set({ usedAt: o.now() })
        .where(
          and(
            eq(schema.authInvitation.tokenHash, hashToken(token)),
            isNull(schema.authInvitation.usedAt),
            isNull(schema.authInvitation.revokedAt),
            gt(schema.authInvitation.expiresAt, o.now()),
          ),
        )
        .returning({ id: schema.authInvitation.id, email: schema.authInvitation.email });
      return won ?? problemOf(await byToken(token));
    },

    async claimById(id) {
      const [won] = await db
        .update(schema.authInvitation)
        .set({ usedAt: o.now() })
        .where(
          and(
            eq(schema.authInvitation.id, id),
            isNull(schema.authInvitation.usedAt),
            isNull(schema.authInvitation.revokedAt),
            gt(schema.authInvitation.expiresAt, o.now()),
          ),
        )
        .returning({ id: schema.authInvitation.id, email: schema.authInvitation.email });
      return won ?? null;
    },

    async openById(id) {
      const [row] = await db
        .select({ id: schema.authInvitation.id, email: schema.authInvitation.email })
        .from(schema.authInvitation)
        .where(
          and(
            eq(schema.authInvitation.id, id),
            isNull(schema.authInvitation.usedAt),
            isNull(schema.authInvitation.revokedAt),
            gt(schema.authInvitation.expiresAt, o.now()),
          ),
        );
      return row ?? null;
    },

    async release(id) {
      await db
        .update(schema.authInvitation)
        .set({ usedAt: null })
        .where(and(eq(schema.authInvitation.id, id), isNull(schema.authInvitation.usedBy)));
    },

    async complete(id, userId) {
      await db
        .update(schema.authInvitation)
        .set({ usedBy: userId })
        .where(eq(schema.authInvitation.id, id));
    },
  };
}
