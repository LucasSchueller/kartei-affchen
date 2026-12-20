import { describe, expect, it } from 'vitest';
import {
  CardSchema,
  KNOWN_REVIEW_KINDS,
  CardScheduleSchema,
  DEFAULT_SETTINGS,
  DayPlanSchema,
  DeckSchema,
  ExamSchema,
  GlossaryEntrySchema,
  GlossarySchema,
  LinkSchema,
  MediaSchema,
  NoteSchema,
  PresetSchema,
  PresetSettingsSchema,
  ReviewLogSchema,
  SchedulerSnapshotSchema,
  SourceSchema,
  UserSettingsSchema,
  StoredSessionSchema,
  PartialPresetSettingsSchema,
  cardIdFor,
  dayPlanIdFor,
  newId,
  nowIso,
  toJsonSchemas,
  type CardSchedule,
} from './index.js';

const T = '2026-12-05T10:00:00.000Z';
const ts = { createdAt: T, updatedAt: T, deletedAt: null };
const schedule: CardSchedule = {
  due: '2000-01-01T00:00:00.000Z',
  lastReview: null,
  stability: 0,
  difficulty: 0,
  state: 0,
  status: 'new',
  reps: 0,
  lapses: 0,
  scheduledDays: 0,
  learningStep: 0,
};
const snapshot = {
  model: 'FSRS-6',
  adapter: 1,
  desiredRetention: 0.9,
  learningSteps: ['1m', '10m'],
  relearningSteps: ['10m'],
  maximumInterval: 36500,
  enableFuzz: true,
  weightsId: null,
};

type Example = [string, { safeParse(v: unknown): unknown }, () => Record<string, unknown>];
const valid: Example[] = [
  [
    'Deck',
    DeckSchema,
    () => ({ id: newId(), parentId: null, name: 'A', position: 'a0', presetId: null, ...ts }),
  ],
  ['Preset', PresetSchema, () => ({ id: newId(), name: 'P', settings: { newPerDay: 5 }, ...ts })],
  ['PresetSettings', PresetSettingsSchema, () => ({ ...DEFAULT_SETTINGS })],
  [
    'Note',
    NoteSchema,
    () => ({
      id: newId(),
      deckId: newId(),
      type: 'basic',
      typeVersion: 1,
      fields: { front: 'x' },
      tags: [],
      tier: 'kern',
      sources: [{ sourceId: newId() }],
      ...ts,
    }),
  ],
  [
    'Card',
    CardSchema,
    () => ({
      id: newId(),
      noteId: newId(),
      ordinal: 0,
      position: 'a0',
      schedule,
      suspended: false,
      ...ts,
    }),
  ],
  ['CardSchedule', CardScheduleSchema, () => ({ ...schedule })],
  [
    'ReviewLog',
    ReviewLogSchema,
    () => ({
      id: newId(),
      cardId: newId(),
      at: T,
      rating: 3,
      durationMs: 1200,
      mode: 'scheduled',
      countedForFsrs: true,
      fsrsBefore: schedule,
      fsrsAfter: schedule,
      scheduler: snapshot,
      deviceId: newId(),
    }),
  ],
  ['SchedulerSnapshot', SchedulerSnapshotSchema, () => ({ ...snapshot })],
  [
    'UserSettings',
    UserSettingsSchema,
    () => ({ dayStartHour: 4, timezone: null, defaultPresetId: null, updatedAt: T }),
  ],
  ['Source', SourceSchema, () => ({ id: newId(), short: 'S', title: 'Buch', ...ts })],
  [
    'Link',
    LinkSchema,
    () => ({ id: newId(), fromNoteId: newId(), to: { tag: 't' }, kind: 'see', ...ts }),
  ],
  ['Glossary', GlossarySchema, () => ({ id: newId(), name: 'G', ...ts })],
  [
    'GlossaryEntry',
    GlossaryEntrySchema,
    () => ({
      id: newId(),
      glossaryId: newId(),
      term: 'T',
      synonyms: [],
      short: 's',
      sources: [],
      ...ts,
    }),
  ],
  [
    'Exam',
    ExamSchema,
    () => ({
      id: newId(),
      name: 'E',
      date: '2027-01-31',
      scope: { deckIds: [newId()] },
      targetRetention: 0.9,
      ...ts,
    }),
  ],
  [
    'DayPlan',
    DayPlanSchema,
    () => ({ id: newId(), date: '2027-01-31', kind: 'shift', minutes: 30, ...ts }),
  ],
  ['Media', MediaSchema, () => ({ id: newId(), mime: 'image/png', hash: 'abc', ...ts })],
];

function parse(
  schema: Example[1],
  value: unknown,
): { success: boolean; data?: Record<string, unknown> } {
  return schema.safeParse(value) as { success: boolean; data?: Record<string, unknown> };
}

describe('schemas', () => {
  it.each(valid)('%s: accepts a valid example', (_n, schema, make) => {
    expect(parse(schema, make()).success).toBe(true);
  });

  it.each(valid)('%s: rejects a missing required field and null', (_n, schema, make) => {
    const bad = make();
    delete bad[Object.keys(bad)[0] as string];
    expect(parse(schema, bad).success).toBe(false);
    expect(parse(schema, null).success).toBe(false);
  });

  it.each(valid)('%s: keeps unknown fields', (_n, schema, make) => {
    const parsed = parse(schema, { ...make(), futureField: { a: 1 } });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.['futureField']).toEqual({ a: 1 });
  });

  it('rejects specific bad values', () => {
    const deck = valid[0]![2]();
    expect(DeckSchema.safeParse({ ...deck, id: 'nope' }).success).toBe(false);
    expect(DeckSchema.safeParse({ ...deck, position: 1 }).success).toBe(false);
    expect(DeckSchema.safeParse({ ...deck, createdAt: '2026-12-05' }).success).toBe(false);
    expect(
      PresetSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, desiredRetention: 0.5 }).success,
    ).toBe(false);
    expect(CardScheduleSchema.safeParse({ ...schedule, state: 4 }).success).toBe(false);
    const card = valid[4]![2]();
    expect(CardSchema.safeParse({ ...card, schedule: { ...schedule, due: 'x' } }).success).toBe(
      false,
    );
  });

  it('keeps unknown fields in nested objects', () => {
    const x = { future: 1 };
    const link = LinkSchema.parse({
      id: newId(),
      fromNoteId: newId(),
      to: { tag: 't', ...x },
      kind: 'see',
      ...ts,
    });
    expect((link.to as Record<string, unknown>)['future']).toBe(1);
    const exam = ExamSchema.parse({
      ...valid[13]![2](),
      scope: { deckIds: [newId()], ...x },
    });
    expect((exam.scope as Record<string, unknown>)['future']).toBe(1);
    const settings = PresetSettingsSchema.parse({
      ...DEFAULT_SETTINGS,
      timer: { pomodoroWork: 25, pomodoroBreak: 5, ...x },
    });
    expect((settings.timer as Record<string, unknown>)['future']).toBe(1);
    const card = CardSchema.parse({
      ...valid[4]![2](),
      subItems: { a: { failCount: 1, ...x } },
    });
    expect((card.subItems?.['a'] as Record<string, unknown>)['future']).toBe(1);
  });

  it('Exam scope needs a deck or a tag, shortTerm and tags are optional (ADR 0019 section 6)', () => {
    const base = valid[13]![2]();
    const ok = (scope: unknown) => ExamSchema.safeParse({ ...base, scope }).success;
    expect(ok({ deckIds: [] })).toBe(false);
    expect(ok({ deckIds: [], tags: [] })).toBe(false);
    expect(ok({ deckIds: [], tags: ['Herz'] })).toBe(true);
    expect(ok({ deckIds: [newId()] })).toBe(true);
    expect(ExamSchema.safeParse({ ...base, shortTerm: true }).success).toBe(true);
    expect(ExamSchema.safeParse({ ...base, shortTerm: 'yes' }).success).toBe(false);
  });

  it('UserSettings accepts the planning fields and stays valid without them (ADR 0019 section 1)', () => {
    const base = {
      dayStartHour: 4,
      timezone: null,
      defaultPresetId: null,
      updatedAt: ts.updatedAt,
    };
    expect(UserSettingsSchema.safeParse(base).success).toBe(true);
    const full = UserSettingsSchema.safeParse({
      ...base,
      dayKinds: [{ key: 'night', label: 'Nacht', minutes: null, color: '#123456' }],
      defaultDailyMinutes: null,
      linkKinds: [{ key: 'mnemonic', label: 'Eselsbruecke', inverseLabel: 'Eselsbruecke fuer' }],
    });
    expect(full.success).toBe(true);
    expect(
      UserSettingsSchema.safeParse({ ...base, dayKinds: [{ key: '', label: 'x', minutes: 1 }] })
        .success,
    ).toBe(false);
  });

  it('Link.to needs at least one target', () => {
    const link = { id: newId(), fromNoteId: newId(), kind: 'see', ...ts };
    expect(LinkSchema.safeParse({ ...link, to: {} }).success).toBe(false);
    expect(LinkSchema.safeParse({ ...link, to: { deckId: newId() } }).success).toBe(true);
  });

  it('validates real calendar dates and UTC-only timestamps', () => {
    const deck = valid[0]![2]();
    expect(DeckSchema.safeParse({ ...deck, createdAt: '2026-02-30T10:00:00.000Z' }).success).toBe(
      false,
    );
    expect(
      DeckSchema.safeParse({ ...deck, createdAt: '2026-12-05T10:00:00.000+01:00' }).success,
    ).toBe(false);
    expect(DeckSchema.safeParse({ ...deck, createdAt: '2026-12-05T10:00:00Z' }).success).toBe(
      false,
    );
    const exam = valid[13]![2]();
    expect(ExamSchema.safeParse({ ...exam, date: '2027-02-31' }).success).toBe(false);
  });

  it('ReviewLog.response is optional, keeps unknown content and must be an object', () => {
    const log = valid[6]![2]();
    expect(ReviewLogSchema.safeParse(log).success).toBe(true);
    const response = { picked: ['a'], future: { x: 1 } };
    expect(parse(ReviewLogSchema, { ...log, response }).data?.['response']).toEqual(response);
    expect(ReviewLogSchema.safeParse({ ...log, response: 'text' }).success).toBe(false);
  });

  it('applies defaults for Deck.archived and ReviewLog.kind', () => {
    expect(DeckSchema.parse(valid[0]![2]()).archived).toBe(false);
    expect(ReviewLogSchema.parse(valid[6]![2]()).kind).toBe('review');
    expect(ReviewLogSchema.safeParse({ ...valid[6]![2](), kind: 'reset' }).success).toBe(true);
  });

  it('ReviewLog keeps unknown kinds', () => {
    const log = ReviewLogSchema.parse({ ...valid[6]![2](), kind: 'future-kind' });
    expect(log.kind).toBe('future-kind');
    expect(KNOWN_REVIEW_KINDS).toContain('review');
  });

  it('Glossary accepts an optional default source', () => {
    expect(GlossarySchema.safeParse({ ...valid[11]![2](), defaultSourceId: newId() }).success).toBe(
      true,
    );
  });

  it('ReviewLog has no updatedAt/deletedAt', () => {
    expect(ReviewLogSchema.shape).not.toHaveProperty('updatedAt');
    expect(ReviewLogSchema.shape).not.toHaveProperty('deletedAt');
  });
});

describe('ids and time', () => {
  it('newId is UUIDv7 and strictly increasing over 1000 calls', () => {
    const ids = Array.from({ length: 1000 }, () => newId());
    for (const id of ids) expect(id[14]).toBe('7');
    for (let i = 1; i < ids.length; i++) expect(ids[i]! > ids[i - 1]!).toBe(true);
    expect(new Set(ids).size).toBe(1000);
  });

  it('cardIdFor is stable, key-specific and note-specific', () => {
    const note = newId();
    expect(cardIdFor(note, 'c1')).toBe(cardIdFor(note, 'c1'));
    expect(cardIdFor(note, 'c1')).not.toBe(cardIdFor(note, 'c2'));
    expect(cardIdFor(note, 'c1')).not.toBe(cardIdFor(newId(), 'c1'));
    expect(cardIdFor(note, '0')[14]).toBe('5');
  });

  it('cardIdFor matches a fixed reference value', () => {
    expect(cardIdFor('0190a000-0000-7000-8000-000000000000', 'c1')).toBe(
      '818daf9f-4774-5571-bbd6-134adabb44da',
    );
  });

  it('dayPlanIdFor is stable per date and differs between dates', () => {
    expect(dayPlanIdFor('2027-01-31')).toBe(dayPlanIdFor('2027-01-31'));
    expect(dayPlanIdFor('2027-01-31')).not.toBe(dayPlanIdFor('2027-02-01'));
    expect(dayPlanIdFor('2027-01-31')[14]).toBe('5');
    expect(dayPlanIdFor('2027-01-31')).toBe('5e16096b-1874-510e-b741-c9549cbc0cdf');
  });

  it('nowIso formats with ms and accepts a clock', () => {
    expect(nowIso(() => new Date(Date.UTC(2026, 11, 5, 10, 0, 0)))).toBe(T);
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});

describe('toJsonSchemas', () => {
  it('returns an object per schema', () => {
    const out = toJsonSchemas();
    expect(Object.keys(out).sort()).toEqual(valid.map(([n]) => n).sort());
    for (const v of Object.values(out)) expect(v).toMatchObject({ type: 'object' });
  });
});

describe('PresetSettings learningSteps format', () => {
  const parse = (learningSteps: string[]) =>
    PresetSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, learningSteps }).success;
  it('accepts minutes, hours and days', () => {
    expect(parse(['1m', '10m', '2h', '1d'])).toBe(true);
  });
  it('rejects malformed steps', () => {
    for (const bad of ['', '0m', '10', 'm', '1.5h', '10 m', '-5m', '1w', '10M']) {
      expect(parse([bad]), bad).toBe(false);
    }
  });
});

describe('ADR 0008 model extensions', () => {
  const sched = {
    due: '2026-01-01T00:00:00.000Z',
    lastReview: null,
    stability: 0,
    difficulty: 0,
    state: 0,
    status: 'new',
    reps: 0,
    lapses: 0,
    scheduledDays: 0,
    learningStep: 0,
  };
  const baseLog = {
    id: '0190a000-0000-7000-8000-000000000001',
    cardId: '0190a000-0000-7000-8000-000000000002',
    at: '2026-01-01T00:00:00.000Z',
    rating: 3,
    durationMs: 1,
    mode: 'scheduled',
    countedForFsrs: true,
    fsrsBefore: sched,
    fsrsAfter: sched,
    scheduler: {
      model: 'FSRS-6',
      adapter: 1,
      desiredRetention: 0.9,
      learningSteps: [],
      relearningSteps: [],
      maximumInterval: 36500,
      enableFuzz: false,
      weightsId: null,
    },
    deviceId: '0190a000-0000-7000-8000-000000000003',
  };

  it('parses old logs without the new fields and logs with them', () => {
    expect(ReviewLogSchema.parse(baseLog).sessionId).toBeUndefined();
    const l = ReviewLogSchema.parse({
      ...baseLog,
      kind: 'undo',
      sessionId: baseLog.id,
      undoes: baseLog.cardId,
      answer: { scheme: 'four', value: 3 },
    });
    expect(l.answer).toEqual({ scheme: 'four', value: 3 });
    expect(KNOWN_REVIEW_KINDS).toContain('undo');
  });

  it('parses old presets and validates the new settings', () => {
    expect(PartialPresetSettingsSchema.parse({ newPerDay: 5 })).toEqual({ newPerDay: 5 });
    expect(
      PartialPresetSettingsSchema.parse({
        mistakesScope: 'days',
        mistakesDays: 3,
        filter: { tags: ['a'], tiers: ['kern'], cardTypes: ['basic'], future: 1 },
      }).filter,
    ).toMatchObject({ future: 1 });
    expect(PartialPresetSettingsSchema.safeParse({ mistakesDays: 0 }).success).toBe(false);
    expect(PartialPresetSettingsSchema.safeParse({ mistakesScope: 'x' }).success).toBe(false);
  });

  it('has defaults for the new settings that satisfy the schema', () => {
    expect(PresetSettingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(DEFAULT_SETTINGS).toMatchObject({
      mistakesScope: 'lastRun',
      mistakesDays: 7,
      failedAfterN: 10,
      learningSteps: ['1m', '10m'],
      learnAhead: '20m',
      orderDue: { order: 'due', subdeckMode: 'mixed' },
      offScheduleRunsAffectFsrs: true,
    });
    // sessionSteps has no default: a missing value falls back to learningSteps (ADR 0013).
    expect(DEFAULT_SETTINGS.sessionSteps).toBeUndefined();
  });

  it('validates the ADR 0013 settings', () => {
    const ok = (x: object) => PartialPresetSettingsSchema.safeParse(x).success;
    expect(ok({ learnAhead: '20m', sessionSteps: ['1m', '10m'] })).toBe(true);
    expect(ok({ learnAhead: '0m' })).toBe(false);
    expect(ok({ sessionSteps: ['x'] })).toBe(false);
    expect(ok({ orderDue: { order: 'fixed', subdeckMode: 'sequential' } })).toBe(true);
    expect(ok({ orderDue: { order: 'x', subdeckMode: 'mixed' } })).toBe(false);
  });

  it('StoredSessionSchema keeps unknown fields and requires the envelope', () => {
    const r = { rootDeckId: baseLog.id, schemaVersion: 1, updatedAt: baseLog.at, plan: [1] };
    expect(StoredSessionSchema.parse(r)).toEqual(r);
    expect(StoredSessionSchema.safeParse({ ...r, schemaVersion: 0 }).success).toBe(false);
  });
});
