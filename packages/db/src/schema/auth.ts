import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Account tables (ADR 0012, section 2). All `auth_*` tables are listed in RLS_EXEMPT: Better Auth
// and the lockout logic read them before an identity exists. Only packages/auth may use them.
// IDs have no default: the app assigns UUIDv7 values.

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => tstz('created_at').notNull().defaultNow();
const updatedAt = () => tstz('updated_at').notNull().defaultNow();

export const authUser = pgTable(
  'auth_user',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('auth_user_email_key').on(t.email),
    check('auth_user_email_lower', sql`${t.email} = lower(${t.email})`),
  ],
);

export const authSession = pgTable(
  'auth_session',
  {
    id: uuid('id').primaryKey(),
    token: text('token').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    expiresAt: tstz('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('auth_session_token_key').on(t.token),
    index('auth_session_user_id_idx').on(t.userId),
  ],
);

export const authAccount = pgTable(
  'auth_account',
  {
    id: uuid('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: tstz('access_token_expires_at'),
    refreshTokenExpiresAt: tstz('refresh_token_expires_at'),
    scope: text('scope'),
    /** Argon2id PHC string for provider `credential`. */
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('auth_account_user_id_idx').on(t.userId)],
);

export const authVerification = pgTable(
  'auth_verification',
  {
    id: uuid('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: tstz('expires_at').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('auth_verification_identifier_idx').on(t.identifier)],
);

export const authInvitation = pgTable(
  'auth_invitation',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull(),
    /** SHA-256 of the token; the token itself is never stored. */
    tokenHash: text('token_hash').notNull(),
    createdBy: uuid('created_by').references(() => authUser.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    expiresAt: tstz('expires_at').notNull(),
    usedAt: tstz('used_at'),
    usedBy: uuid('used_by').references(() => authUser.id, { onDelete: 'set null' }),
    revokedAt: tstz('revoked_at'),
  },
  (t) => [
    index('auth_invitation_email_idx').on(t.email),
    uniqueIndex('auth_invitation_token_hash_key').on(t.tokenHash),
  ],
);

export const authRateLimit = pgTable('auth_rate_limit', {
  /** `rule:HMAC(ip or account)`. */
  key: text('key').primaryKey(),
  windowStart: tstz('window_start')
    .notNull()
    .default(sql`now()`),
  hits: integer('hits').notNull().default(1),
});

export const authLockout = pgTable('auth_lockout', {
  /** HMAC of the address; also used for addresses without an account. */
  subject: text('subject').primaryKey(),
  failures: integer('failures').notNull().default(0),
  level: integer('level').notNull().default(0),
  lockedUntil: tstz('locked_until'),
  lastFailureAt: tstz('last_failure_at'),
});

/** Tombstone so media of a deleted account can be removed later. No foreign key on purpose. */
export const authDeletedUser = pgTable('auth_deleted_user', {
  userId: uuid('user_id').primaryKey(),
  deletedAt: tstz('deleted_at')
    .notNull()
    .default(sql`now()`),
});

/** WebAuthn credentials (ADR 0020 section 5); model of the `@better-auth/passkey` plugin. */
export const authPasskey = pgTable(
  'auth_passkey',
  {
    id: uuid('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    transports: text('transports'),
    aaguid: text('aaguid'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('auth_passkey_credential_id_key').on(t.credentialID),
    index('auth_passkey_user_id_idx').on(t.userId),
  ],
);

// Connector for Claude (ADR 0029): our own OAuth tables, not used by Better Auth. Codes and tokens
// are stored as SHA-256 only. Ending a connection deletes its grant; everything else cascades.

/** One consent of a user: an active connection of a client with its rights. */
export const authConnectorGrant = pgTable(
  'auth_connector_grant',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    /** Granted rights, separated by spaces (OAuth `scope`). */
    scope: text('scope').notNull(),
    createdAt: createdAt(),
    lastUsedAt: tstz('last_used_at'),
  },
  (t) => [index('auth_connector_grant_user_id_idx').on(t.userId)],
);

export const authConnectorCode = pgTable(
  'auth_connector_code',
  {
    codeHash: text('code_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    clientId: text('client_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    scope: text('scope').notNull(),
    /** PKCE `S256` challenge. */
    challenge: text('challenge').notNull(),
    expiresAt: tstz('expires_at').notNull(),
    /** Set once the code was redeemed; a second attempt then ends this connection. */
    grantId: uuid('grant_id').references(() => authConnectorGrant.id, { onDelete: 'cascade' }),
  },
  (t) => [index('auth_connector_code_user_id_idx').on(t.userId)],
);

export const authConnectorToken = pgTable(
  'auth_connector_token',
  {
    tokenHash: text('token_hash').primaryKey(),
    grantId: uuid('grant_id')
      .notNull()
      .references(() => authConnectorGrant.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['access', 'refresh'] }).notNull(),
    createdAt: createdAt(),
    expiresAt: tstz('expires_at').notNull(),
    /** Refresh tokens only: when a newer one was issued for it. */
    replacedAt: tstz('replaced_at'),
  },
  (t) => [
    index('auth_connector_token_grant_id_idx').on(t.grantId),
    check('auth_connector_token_kind', sql`${t.kind} IN ('access', 'refresh')`),
  ],
);

/** Tables for Better Auth's drizzleAdapter. */
export const authSchema = {
  user: authUser,
  session: authSession,
  account: authAccount,
  verification: authVerification,
  passkey: authPasskey,
};
