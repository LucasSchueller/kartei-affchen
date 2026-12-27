import {
  PartialPresetSettingsSchema,
  type Deck,
  type Id,
  type Preset,
  type PresetSettings,
  type SettingSource,
} from '@kartei/core';
import type { IconName } from '@kartei/ui';

export type FieldKey =
  | 'selection'
  | 'order'
  | 'orderDue'
  | 'subdeckMode'
  | 'failedHandling'
  | 'failedAfterN'
  | 'learningSteps'
  | 'sessionSteps'
  | 'learnAhead'
  | 'mistakesScope'
  | 'mistakesDays'
  | 'filter'
  | 'maxRetryRounds'
  | 'offScheduleRunsAffectFsrs'
  | 'resumeInterrupted'
  | 'ratingScheme'
  | 'desiredRetention'
  | 'newPerDay'
  | 'reviewLimitPerDay'
  | 'showTier'
  | 'autoLinkGlossary'
  | 'glossaryIds'
  | 'studyLinkedOnFail'
  | 'buryRelated'
  | 'timer';

export type FieldKind =
  | 'enum'
  /** Like `enum`, for a few short options that are all visible. */
  | 'segments'
  | 'orderDue'
  | 'bool'
  | 'int'
  | 'optInt'
  | 'percent'
  | 'steps'
  | 'step'
  | 'tiers'
  | 'glossaries'
  | 'filter'
  | 'timer';
export type GroupKey = 'main' | 'order' | 'mistakes' | 'session' | 'glossary' | 'expert';

export interface FieldDef {
  key: FieldKey;
  /** A function when the place depends on other choices. */
  group: GroupKey | ((s: Partial<PresetSettings>) => GroupKey);
  kind: FieldKind;
  options?: readonly string[];
  /** Picture next to the label, for the main settings. */
  icon?: IconName;
  /** Option marked as recommended in the list of choices. */
  recommended?: string;
  /** Integer fields: 0 is a valid value. */
  allowZero?: boolean;
  /** Integer fields: how much the minus and plus buttons change. */
  step?: number;
  /** Hidden when the dependent choice does not apply (Konzept 4.2). */
  visible?: (s: Partial<PresetSettings>) => boolean;
}

/** `order-subdeckMode` pairs offered for due cards (ADR 0013 section 7). */
export const ORDER_DUE_OPTIONS = [
  'due-mixed',
  'due-sequential',
  'fixed-sequential',
  'random-mixed',
  'random-sequential',
  'interleaved-mixed',
] as const;

/**
 * Settings for whole runs. With "due cards" chosen they only matter for the occasional extra run,
 * so they move out of the way and the order group shows a single order.
 */
const wholeRunGroup = (s: Partial<PresetSettings>): GroupKey =>
  s.selection === 'due' ? 'expert' : 'order';

export const groupOf = (def: FieldDef, s: Partial<PresetSettings>): GroupKey =>
  typeof def.group === 'function' ? def.group(s) : def.group;

export const FIELDS: readonly FieldDef[] = [
  { key: 'newPerDay', group: 'main', kind: 'int', allowZero: true, step: 5, icon: 'sparkles' },
  {
    key: 'selection',
    group: 'main',
    kind: 'enum',
    options: ['due', 'all', 'mistakes', 'filter'],
    recommended: 'due',
    icon: 'stacks',
  },
  {
    key: 'mistakesScope',
    group: 'main',
    kind: 'enum',
    options: ['lastRun', 'days'],
    visible: (s) => s.selection === 'mistakes',
  },
  {
    key: 'mistakesDays',
    group: 'main',
    kind: 'int',
    visible: (s) => s.selection === 'mistakes' && s.mistakesScope === 'days',
  },
  { key: 'filter', group: 'main', kind: 'filter', visible: (s) => s.selection === 'filter' },
  {
    key: 'orderDue',
    group: 'order',
    kind: 'orderDue',
    options: ORDER_DUE_OPTIONS,
    recommended: 'due-mixed',
    visible: (s) => s.selection === 'due',
  },
  {
    key: 'order',
    group: wholeRunGroup,
    kind: 'enum',
    options: ['fixed', 'random', 'interleaved', 'due'],
  },
  { key: 'subdeckMode', group: wholeRunGroup, kind: 'enum', options: ['sequential', 'mixed'] },
  { key: 'showTier', group: 'order', kind: 'tiers' },
  { key: 'reviewLimitPerDay', group: 'order', kind: 'int', allowZero: true, step: 10 },
  {
    key: 'failedHandling',
    group: 'main',
    kind: 'enum',
    options: ['endOfRun', 'afterNCards', 'learningSteps', 'none'],
    recommended: 'endOfRun',
    icon: 'repeat',
  },
  {
    key: 'failedAfterN',
    group: 'main',
    kind: 'int',
    visible: (s) => s.failedHandling === 'afterNCards',
  },
  {
    key: 'sessionSteps',
    group: 'main',
    kind: 'steps',
    visible: (s) => s.failedHandling === 'learningSteps',
  },
  {
    key: 'maxRetryRounds',
    group: 'mistakes',
    kind: 'optInt',
    allowZero: true,
    visible: (s) => s.failedHandling !== 'none',
  },
  {
    key: 'studyLinkedOnFail',
    group: 'mistakes',
    kind: 'bool',
    // Without a failure round there is nowhere to put linked cards (engine `addLinked`).
    visible: (s) => s.failedHandling !== 'none',
  },
  {
    key: 'ratingScheme',
    group: 'main',
    kind: 'segments',
    options: ['binary', 'four', 'confidence5'],
    icon: 'circleCheck',
  },
  { key: 'resumeInterrupted', group: 'session', kind: 'bool' },
  { key: 'timer', group: 'session', kind: 'timer' },
  { key: 'autoLinkGlossary', group: 'glossary', kind: 'enum', options: ['off', 'first', 'all'] },
  { key: 'glossaryIds', group: 'glossary', kind: 'glossaries' },
  { key: 'desiredRetention', group: 'expert', kind: 'percent' },
  { key: 'learningSteps', group: 'expert', kind: 'steps' },
  { key: 'learnAhead', group: 'expert', kind: 'step' },
  { key: 'offScheduleRunsAffectFsrs', group: 'expert', kind: 'bool' },
  { key: 'buryRelated', group: 'expert', kind: 'bool' },
];

/** Below the main settings, most used first; the last one holds what most people never touch. */
export const MORE_GROUPS = ['order', 'mistakes', 'session', 'glossary', 'expert'] as const;
export const TIERS = ['kern', 'vertiefung'] as const;

/** Pomodoro timer: off, or work and break minutes (ADR 0019 section 7). */
export interface TimerDraft {
  on: boolean;
  work: string;
  rest: string;
}

/** Suggested values when the timer is switched on (Konzept 4.9). */
export const TIMER_SUGGESTION = { pomodoroWork: 50, pomodoroBreak: 20 } as const;
export const TIMER_LIMITS = { work: [5, 120], rest: [1, 60] } as const;

export interface FilterDraft {
  tags: string;
  tiers: string[];
  cardTypes: string[];
}

/** Editable form of a value: strings for text inputs, booleans, tier lists, filter parts. */
export type Draft = string | boolean | string[] | FilterDraft | TimerDraft;

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

export const draftText = (d: Draft): string => (typeof d === 'string' ? d : '');

const splitList = (s: string): string[] =>
  s
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '');

export function toDraft(def: FieldDef, value: unknown): Draft {
  switch (def.kind) {
    case 'bool':
      return value === true;
    case 'enum':
    case 'segments':
      return typeof value === 'string' ? value : '';
    case 'orderDue': {
      const v = value as { order?: string; subdeckMode?: string } | undefined;
      // Three stored pairs mean the same to the session engine; the list offers one of them.
      if (v?.order === 'interleaved' || (v?.order === 'fixed' && v.subdeckMode === 'mixed')) {
        return 'interleaved-mixed';
      }
      return v?.order && v.subdeckMode ? `${v.order}-${v.subdeckMode}` : '';
    }
    case 'int':
    case 'optInt':
      return typeof value === 'number' ? String(value) : '';
    case 'percent':
      return typeof value === 'number' ? String(Math.round(value * 1000) / 10) : '';
    case 'steps':
      return Array.isArray(value) ? value.join(', ') : '';
    case 'step':
      return typeof value === 'string' ? value : '';
    case 'tiers':
    case 'glossaries':
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
    case 'timer': {
      const v = value as { pomodoroWork?: number; pomodoroBreak?: number } | null | undefined;
      return {
        on: Boolean(v),
        work: String(v?.pomodoroWork ?? TIMER_SUGGESTION.pomodoroWork),
        rest: String(v?.pomodoroBreak ?? TIMER_SUGGESTION.pomodoroBreak),
      };
    }
    case 'filter': {
      const f = (value ?? {}) as { tags?: string[]; tiers?: string[]; cardTypes?: string[] };
      return {
        tags: (f.tags ?? []).join(', '),
        tiers: f.tiers ?? [],
        cardTypes: f.cardTypes ?? [],
      };
    }
  }
}

function fail(code: string): Parsed {
  return { ok: false, error: `presets.error.${code}` };
}

/**
 * Converts a draft to a value and checks it with `PartialPresetSettingsSchema`.
 * `error` is an i18n key. An empty optional number yields `value: undefined`.
 */
export function parseDraft(def: FieldDef, draft: Draft, allowEmpty = true): Parsed {
  let value: unknown;
  switch (def.kind) {
    case 'bool':
    case 'enum':
    case 'segments':
    case 'tiers':
    case 'glossaries':
      value = draft;
      break;
    case 'int':
    case 'optInt': {
      const text = draftText(draft).trim();
      if (text === '') {
        return def.kind === 'optInt' && allowEmpty
          ? { ok: true, value: undefined }
          : fail('required');
      }
      if (!/^\d+$/.test(text)) return fail('int');
      const n = Number(text);
      if (n === 0 && def.allowZero !== true) return fail('positive');
      value = n;
      break;
    }
    case 'percent': {
      const text = draftText(draft).trim().replace(',', '.');
      if (text === '') return fail('required');
      const n = Number(text);
      if (!Number.isFinite(n) || n < 70 || n > 97) return fail('retention');
      value = n / 100;
      break;
    }
    case 'steps': {
      const steps = splitList(draftText(draft));
      if (steps.length === 0) return fail('stepsEmpty');
      if (!steps.every((s) => /^[1-9]\d*[mhd]$/.test(s))) return fail('steps');
      value = steps;
      break;
    }
    case 'orderDue': {
      const [order, subdeckMode] = draftText(draft).split('-');
      value = { order, subdeckMode };
      break;
    }
    case 'step': {
      const text = draftText(draft).trim();
      if (text === '') return fail('stepsEmpty');
      if (!/^[1-9]\d*[mhd]$/.test(text)) return fail('steps');
      value = text;
      break;
    }
    case 'timer': {
      const d = draft as TimerDraft;
      if (!d.on) {
        value = null;
        break;
      }
      const work = Number(d.work.trim());
      const rest = Number(d.rest.trim());
      const okWork =
        Number.isInteger(work) && work >= TIMER_LIMITS.work[0] && work <= TIMER_LIMITS.work[1];
      const okRest =
        Number.isInteger(rest) && rest >= TIMER_LIMITS.rest[0] && rest <= TIMER_LIMITS.rest[1];
      if (!okWork) return fail('timerWork');
      if (!okRest) return fail('timerBreak');
      value = { pomodoroWork: work, pomodoroBreak: rest };
      break;
    }
    case 'filter': {
      const d = draft as FilterDraft;
      const f: Record<string, string[]> = {};
      if (splitList(d.tags).length > 0) f['tags'] = splitList(d.tags);
      if (d.tiers.length > 0) f['tiers'] = d.tiers;
      if (d.cardTypes.length > 0) f['cardTypes'] = d.cardTypes;
      value = f;
      break;
    }
  }
  const checked = PartialPresetSettingsSchema.safeParse({ [def.key]: value });
  if (!checked.success) return fail('invalid');
  return { ok: true, value };
}

/**
 * Next value of the minus and plus buttons. An empty field means "no limit", so plus starts at 1
 * and never at 0, which would switch the thing off.
 */
export function stepped(def: FieldDef, draft: Draft, direction: 1 | -1): string {
  const min = def.allowZero === true ? 0 : 1;
  const text = draftText(draft).trim();
  if (!/^\d+$/.test(text)) return '1';
  return String(Math.max(min, Number(text) + direction * (def.step ?? 1)));
}

export interface SourceLabel {
  key: string;
  params: Record<string, string>;
}

/**
 * Human-readable origin of a setting. With `viaDeckId: null`, own vs. default preset can only be
 * told apart by comparing with the default preset id (review note on `explainSettings`).
 */
export function describeSource(
  source: SettingSource,
  ctx: {
    deck: Deck;
    decks: ReadonlyMap<Id, Deck>;
    presets: ReadonlyMap<Id, Preset>;
    defaultPresetId: Id | null;
  },
): SourceLabel {
  const deckName = (id: Id) => ctx.decks.get(id)?.name ?? '';
  const presetName = (id: Id) => ctx.presets.get(id)?.name ?? '';
  switch (source.kind) {
    case 'default':
      return { key: 'presets.source.default', params: {} };
    case 'override':
      return source.deckId === ctx.deck.id
        ? { key: 'presets.source.overrideHere', params: {} }
        : { key: 'presets.source.overrideAncestor', params: { deck: deckName(source.deckId) } };
    case 'preset':
      if (source.viaDeckId !== null) {
        return {
          key: 'presets.source.inherited',
          params: { deck: deckName(source.viaDeckId), preset: presetName(source.presetId) },
        };
      }
      if (source.presetId === ctx.defaultPresetId && ctx.deck.presetId !== source.presetId) {
        return {
          key: 'presets.source.defaultPreset',
          params: { preset: presetName(source.presetId) },
        };
      }
      return { key: 'presets.source.own', params: { preset: presetName(source.presetId) } };
  }
}
