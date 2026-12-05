import { z } from 'zod';
import * as s from './schema/entities.js';
import { PresetSettingsSchema } from './schema/settings.js';

const schemas = {
  Deck: s.DeckSchema,
  Preset: s.PresetSchema,
  PresetSettings: PresetSettingsSchema,
  Note: s.NoteSchema,
  Card: s.CardSchema,
  CardSchedule: s.CardScheduleSchema,
  ReviewLog: s.ReviewLogSchema,
  SchedulerSnapshot: s.SchedulerSnapshotSchema,
  UserSettings: s.UserSettingsSchema,
  Source: s.SourceSchema,
  Link: s.LinkSchema,
  Glossary: s.GlossarySchema,
  GlossaryEntry: s.GlossaryEntrySchema,
  Exam: s.ExamSchema,
  DayPlan: s.DayPlanSchema,
  Media: s.MediaSchema,
};

/** JSON Schema (draft 2020-12) per entity name. */
export function toJsonSchemas(): Record<string, unknown> {
  return Object.fromEntries(Object.entries(schemas).map(([k, v]) => [k, z.toJSONSchema(v)]));
}
