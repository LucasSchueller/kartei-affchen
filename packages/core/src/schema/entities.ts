import { z } from 'zod';
import {
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  SourceRefSchema,
  TierSchema,
  timestampShape,
} from './common.js';
import { PartialPresetSettingsSchema } from './settings.js';

export const DeckSchema = z.looseObject({
  id: IdSchema,
  parentId: IdSchema.nullable(),
  /** Hidden from the default tree, kept for history. */
  archived: z.boolean().default(false),
  name: z.string().min(1),
  /** Fractional index, compare by code units. */
  position: z.string().min(1),
  color: z.string().optional(),
  icon: z.string().optional(),
  /** null = inherit from parent deck. */
  presetId: IdSchema.nullable(),
  overrides: PartialPresetSettingsSchema.optional(),
  description: z.string().optional(),
  ...timestampShape,
});
export type Deck = z.infer<typeof DeckSchema>;

export const PresetSchema = z.looseObject({
  id: IdSchema,
  name: z.string().min(1),
  settings: PartialPresetSettingsSchema,
  ...timestampShape,
});
export type Preset = z.infer<typeof PresetSchema>;

export const NoteSchema = z.looseObject({
  id: IdSchema,
  deckId: IdSchema,
  type: z.string().min(1),
  typeVersion: z.number().int().nonnegative(),
  fields: z.record(z.string(), z.unknown()),
  tags: z.array(z.string()),
  tier: TierSchema,
  sources: z.array(SourceRefSchema),
  externalId: z.string().optional(),
  license: z.string().optional(),
  extra: z.string().optional(),
  annotation: z.string().optional(),
  /**
   * `updatedAt` from before the deletion, which overwrites it. Tells an import that brings the
   * note back whether it was edited here (ADR 0032). Only meaningful while `deletedAt` is set.
   */
  updatedBeforeDelete: IsoDateTimeSchema.optional(),
  ...timestampShape,
});
export type Note = z.infer<typeof NoteSchema>;

/** The note soft-deleted at `t`. */
export const deletedNote = (n: Note, t: string): Note => ({
  ...n,
  updatedBeforeDelete: n.updatedAt,
  deletedAt: t,
  updatedAt: t,
});

/** ts-fsrs card without cardId, times as ISO strings (ADR 0007). */
export const CardScheduleSchema = z.looseObject({
  due: IsoDateTimeSchema,
  lastReview: IsoDateTimeSchema.nullable(),
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  state: z.number().int().min(0).max(3),
  status: z.enum(['new', 'learning', 'review']),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  scheduledDays: z.number().nonnegative(),
  learningStep: z.number().int().nonnegative(),
});
export type CardSchedule = z.infer<typeof CardScheduleSchema>;

export const CardSchema = z.looseObject({
  id: IdSchema,
  noteId: IdSchema,
  ordinal: z.number().int().nonnegative(),
  /** Fractional index, compare by code units. */
  position: z.string().min(1),
  schedule: CardScheduleSchema,
  suspended: z.boolean(),
  buriedUntil: IsoDateTimeSchema.optional(),
  flags: z.array(z.string()).optional(),
  /** The user's question or finding on a marked card (ADR 0030); empty = none. */
  markNote: z.string().optional(),
  subItems: z
    .record(
      z.string(),
      z.looseObject({
        lastFailed: IsoDateTimeSchema.optional(),
        failCount: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  ...timestampShape,
});
export type Card = z.infer<typeof CardSchema>;

function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const SchedulerSnapshotSchema = z.looseObject({
  model: z.literal('FSRS-6'),
  /** 1 = ts-fsrs counts days in UTC; 2 = days follow the study day given by `timezone`/`dayStartHour` (ADR 0014). */
  adapter: z.union([z.literal(1), z.literal(2)]),
  /** Adapter 2 only: IANA zone the study day was computed in. */
  timezone: z.string().min(1).refine(isTimeZone, 'Not a valid IANA time zone').optional(),
  /** Adapter 2 only: hour (0..23) at which the study day begins. */
  dayStartHour: z.number().int().min(0).max(23).optional(),
  desiredRetention: z.number().min(0.7).max(0.97),
  learningSteps: z.array(z.string()),
  relearningSteps: z.array(z.string()),
  maximumInterval: z.number().int().positive(),
  enableFuzz: z.boolean(),
  /** null = default weights. */
  weightsId: z.string().nullable(),
});
export type SchedulerSnapshot = z.infer<typeof SchedulerSnapshotSchema>;

/** Known review kinds; the field is an open string (unknown kinds are preserved). */
export const KNOWN_REVIEW_KINDS = ['review', 'manual', 'reset', 'undo'] as const;

/** Immutable: only id and at, no updatedAt/deletedAt (ADR 0005). */
export const ReviewLogSchema = z.looseObject({
  id: IdSchema,
  cardId: IdSchema,
  at: IsoDateTimeSchema,
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  durationMs: z.number().int().nonnegative(),
  mode: z.enum(['scheduled', 'offSchedule', 'exam', 'retryRound']),
  countedForFsrs: z.boolean(),
  /** 'review' = normal rating, 'undo' withdraws another log (ADR 0008); 'manual' and 'reset' are reserved (ADR 0007). */
  kind: z.string().min(1).default('review'),
  failedSubItems: z.array(z.string()).optional(),
  /** Study session that produced the log (ADR 0008). */
  sessionId: IdSchema.optional(),
  /** Raw key of the rating scheme, for statistics. */
  answer: z.looseObject({ scheme: z.string().min(1), value: z.number() }).optional(),
  /** Card-type specific answer detail (ADR 0010); opaque to the core. */
  response: z.looseObject({}).optional(),
  /** Only for kind 'undo': id of the withdrawn log. */
  undoes: IdSchema.optional(),
  /** Only for kind 'reset': logs at or after its `at` that it voids as well (ADR 0007). */
  discards: z.array(IdSchema).optional(),
  fsrsBefore: CardScheduleSchema,
  fsrsAfter: CardScheduleSchema,
  scheduler: SchedulerSnapshotSchema,
  deviceId: IdSchema,
});
export type ReviewLog = z.infer<typeof ReviewLogSchema>;

export const DayKindSchema = z.looseObject({
  key: z.string().min(1),
  label: z.string(),
  minutes: z.number().nonnegative().nullable(),
  color: z.string().optional(),
});
export type DayKind = z.infer<typeof DayKindSchema>;

export const LinkKindSchema = z.looseObject({
  key: z.string().min(1),
  label: z.string(),
  inverseLabel: z.string().optional(),
});
export type LinkKindDef = z.infer<typeof LinkKindSchema>;

export const UserSettingsSchema = z.looseObject({
  dayStartHour: z.number().int().min(0).max(23),
  /** null = device time zone. */
  timezone: z.string().nullable(),
  defaultPresetId: IdSchema.nullable(),
  /**
   * Days after the last backup until the home page reminds of a new one; 0 = off. Missing means
   * `DEFAULT_BACKUP_REMINDER_DAYS` (optional so older data and backups stay valid, ADR 0016).
   */
  backupReminderDays: z.number().int().min(0).max(365).optional(),
  /** Day kinds of the duty plan; `minutes: null` = no limit. Missing = `DEFAULT_DAY_KINDS` (ADR 0019 section 1). */
  dayKinds: z.array(DayKindSchema).optional(),
  /** Budget for days without a plan entry; null or missing = no limit. */
  defaultDailyMinutes: z.number().nonnegative().nullable().optional(),
  /** Custom link kinds in addition to `BUILTIN_LINK_KINDS`. */
  linkKinds: z.array(LinkKindSchema).optional(),
  updatedAt: IsoDateTimeSchema,
});
export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_BACKUP_REMINDER_DAYS = 3;

export const DEFAULT_USER_SETTINGS = {
  dayStartHour: 4,
  timezone: null,
  defaultPresetId: null,
} as const;

/** Envelope of a persisted study session; `packages/session` validates the content (ADR 0008). */
export const StoredSessionSchema = z.looseObject({
  rootDeckId: IdSchema,
  schemaVersion: z.number().int().min(1),
  updatedAt: IsoDateTimeSchema,
});
export type StoredSession = z.infer<typeof StoredSessionSchema>;

export const SourceSchema = z.looseObject({
  id: IdSchema,
  short: z.string().min(1),
  title: z.string(),
  edition: z.string().optional(),
  year: z.number().int().optional(),
  pageOffset: z.number().int().optional(),
  version: z.string().optional(),
  license: z.string().optional(),
  /** Web address of the work; only shown as a link after `webUrl` accepted it. */
  url: z.string().optional(),
  ...timestampShape,
});
export type Source = z.infer<typeof SourceSchema>;

export const LinkSchema = z.looseObject({
  id: IdSchema,
  fromNoteId: IdSchema,
  to: z
    .looseObject({
      noteId: IdSchema.optional(),
      deckId: IdSchema.optional(),
      tag: z.string().optional(),
    })
    .refine((t) => t.noteId !== undefined || t.deckId !== undefined || t.tag !== undefined, {
      message: 'link target needs noteId, deckId or tag',
    }),
  kind: z.string().min(1),
  note: z.string().optional(),
  ...timestampShape,
});
export type Link = z.infer<typeof LinkSchema>;

export const GlossarySchema = z.looseObject({
  id: IdSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  /** Optional default source for entries of this glossary. */
  defaultSourceId: IdSchema.optional(),
  ...timestampShape,
});
export type Glossary = z.infer<typeof GlossarySchema>;

export const GlossaryEntrySchema = z.looseObject({
  id: IdSchema,
  glossaryId: IdSchema,
  term: z.string().min(1),
  synonyms: z.array(z.string()),
  latin: z.string().optional(),
  short: z.string(),
  long: z.string().optional(),
  sources: z.array(SourceRefSchema),
  image: IdSchema.optional(),
  ...timestampShape,
});
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;

export const ExamSchema = z.looseObject({
  id: IdSchema,
  name: z.string().min(1),
  date: IsoDateSchema,
  scope: z
    .looseObject({
      deckIds: z.array(IdSchema),
      /** A card belongs to the exam if its note is in a deck or carries one of the tags. */
      tags: z.array(z.string().min(1)).optional(),
      query: z.string().optional(),
    })
    .refine((s) => s.deckIds.length > 0 || (s.tags?.length ?? 0) > 0, {
      message: 'exam scope needs at least one deck or tag',
    }),
  targetRetention: z.number().min(0.7).max(0.99),
  /** Short-term mode ("exam in 7 days"). */
  shortTerm: z.boolean().optional(),
  ...timestampShape,
});
export type Exam = z.infer<typeof ExamSchema>;

export const DayPlanSchema = z.looseObject({
  id: IdSchema,
  date: IsoDateSchema,
  kind: z.string().min(1),
  /** `null` = no limit (kept when the day kind is deleted later). */
  minutes: z.number().nonnegative().nullable(),
  ...timestampShape,
});
export type DayPlan = z.infer<typeof DayPlanSchema>;

export const MediaSchema = z.looseObject({
  id: IdSchema,
  mime: z.string().min(1),
  hash: z.string().min(1),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  /**
   * Pixel size of the original image before scaling down (EXIF orientation applied). Needed to
   * convert pixel coordinates of imported occlusion shapes (ADR 0015 section 5). Optional:
   * records stored before M4 lack it.
   */
  originalWidth: z.number().int().positive().optional(),
  originalHeight: z.number().int().positive().optional(),
  /** Size in bytes of the stored blob (ADR 0010). */
  size: z.number().int().nonnegative().optional(),
  /** Original file name, for display in the editor only. */
  originalName: z.string().optional(),
  license: z.string().optional(),
  ...timestampShape,
});
export type Media = z.infer<typeof MediaSchema>;
