import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { ownedByUser } from '../rls.js';
import { authUser } from './auth.js';

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/**
 * Cards Claude proposed (ADR 0026 section 1). Deliberately apart from the sync tables: only the
 * app turns an accepted proposal into notes, through its own repository and the normal sync.
 */
export const connectorProposal = pgTable(
  'connector_proposal',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => authUser.id, { onDelete: 'cascade' }),
    id: uuid('id').notNull(),
    title: text('title').notNull(),
    /** `ProposalPayload` of @kartei/connector. */
    payload: jsonb('payload').notNull(),
    noteCount: integer('note_count').notNull(),
    status: text('status', { enum: ['open', 'accepted', 'rejected'] })
      .notNull()
      .default('open'),
    /** Notes the user took over; set with the decision. */
    acceptedCount: integer('accepted_count'),
    createdAt: tstz('created_at').notNull().defaultNow(),
    decidedAt: tstz('decided_at'),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    index('connector_proposal_status').on(t.userId, t.status, t.createdAt),
    check('connector_proposal_status_known', sql`${t.status} IN ('open', 'accepted', 'rejected')`),
    ownedByUser('connector_proposal'),
  ],
).enableRLS();
