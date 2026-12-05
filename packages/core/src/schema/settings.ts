import { z } from 'zod';
import { IdSchema, TierSchema } from './common.js';

/** Extra selection criteria for `selection: 'filter'` (ADR 0008). */
export const SessionFilterSchema = z.looseObject({
  tags: z.array(z.string()).optional(),
  tiers: z.array(TierSchema).optional(),
  cardTypes: z.array(z.string()).optional(),
});
export type SessionFilter = z.infer<typeof SessionFilterSchema>;

export const PresetSettingsSchema = z.looseObject({
  selection: z.enum(['due', 'all', 'mistakes', 'filter']),
  order: z.enum(['fixed', 'random', 'interleaved', 'due']),
  subdeckMode: z.enum(['sequential', 'mixed']),
  failedHandling: z.enum(['endOfRun', 'afterNCards', 'learningSteps', 'none']),
  mistakesScope: z.enum(['lastRun', 'days']).optional(),
  mistakesDays: z.number().int().positive().optional(),
  filter: SessionFilterSchema.optional(),
  failedAfterN: z.number().int().positive().optional(),
  learningSteps: z.array(z.string().regex(/^[1-9]\d*[mhd]$/)).optional(),
  /** Session-local steps of `failedHandling: 'learningSteps'`; missing = `learningSteps` (ADR 0013). */
  sessionSteps: z.array(z.string().regex(/^[1-9]\d*[mhd]$/)).optional(),
  /** Learning cards due within this time are shown early when nothing else is left (ADR 0013). */
  learnAhead: z
    .string()
    .regex(/^[1-9]\d*[mhd]$/)
    .optional(),
  /** Order and sub-deck mode used instead of `order` / `subdeckMode` for `selection: 'due'`. */
  orderDue: z
    .looseObject({
      order: z.enum(['fixed', 'random', 'interleaved', 'due']),
      subdeckMode: z.enum(['sequential', 'mixed']),
    })
    .optional(),
  maxRetryRounds: z.number().int().nonnegative().optional(),
  offScheduleRunsAffectFsrs: z.boolean(),
  resumeInterrupted: z.boolean(),
  ratingScheme: z.enum(['binary', 'four', 'confidence5']),
  desiredRetention: z.number().min(0.7).max(0.97),
  newPerDay: z.number().int().nonnegative(),
  reviewLimitPerDay: z.number().int().nonnegative(),
  dailyMinutes: z.number().positive().optional(),
  showTier: z.array(TierSchema),
  autoLinkGlossary: z.enum(['off', 'first', 'all']),
  glossaryIds: z.array(IdSchema),
  studyLinkedOnFail: z.boolean(),
  buryRelated: z.boolean(),
  timer: z
    .looseObject({ pomodoroWork: z.number().positive(), pomodoroBreak: z.number().positive() })
    .nullable(),
  fsrsParams: z.array(z.number()).optional(),
});
export type PresetSettings = z.infer<typeof PresetSettingsSchema>;

/** Overrides and preset contents are partial; resolution happens in presets.ts (A2). */
export const PartialPresetSettingsSchema = PresetSettingsSchema.partial();
export type PartialPresetSettings = z.infer<typeof PartialPresetSettingsSchema>;

/** Complete defaults in code; values are an initial proposal (Konzept 4). */
export const DEFAULT_SETTINGS: PresetSettings = {
  selection: 'due',
  order: 'fixed',
  subdeckMode: 'sequential',
  failedHandling: 'endOfRun',
  failedAfterN: 10,
  learningSteps: ['1m', '10m'],
  learnAhead: '20m',
  orderDue: { order: 'due', subdeckMode: 'mixed' },
  mistakesScope: 'lastRun',
  mistakesDays: 7,
  offScheduleRunsAffectFsrs: true,
  resumeInterrupted: true,
  // Two buttons (known / not known) by default, Melli's answer; four and confidence5 stay selectable.
  ratingScheme: 'binary',
  desiredRetention: 0.9,
  newPerDay: 20,
  reviewLimitPerDay: 200,
  showTier: ['kern', 'vertiefung'],
  autoLinkGlossary: 'off',
  glossaryIds: [],
  studyLinkedOnFail: false,
  buryRelated: false,
  timer: null,
};
