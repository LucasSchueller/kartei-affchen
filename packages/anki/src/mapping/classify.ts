import { EXPORT_CSS_MARKER } from '../export/notetypes.js';
import type { AnkiNotetype } from '../types.js';
import { templateRefs } from './template.js';

/** How the notes of a notetype are mapped (ADR 0015 section 2). Detected by structure, never by name. */
export type NotetypeClass =
  | { kind: 'imageOcclusion' }
  | { kind: 'imageOcclusionAddon' }
  | { kind: 'cloze'; textField: number }
  | { kind: 'basic'; front: number; back: number; reverseTemplate: boolean }
  | { kind: 'fallback'; reason: 'noPattern' | 'noClozeField' };

const ADDON_FIELDS = ['ID (hidden)', 'Question Mask', 'Original Mask'];

/** Fields that are only ever used as a section condition (e.g. "add reverse": a flag, not content). */
export function conditionOnlyFields(nt: AnkiNotetype): Set<string> {
  const shown = new Set<string>();
  const cond = new Set<string>();
  for (const t of nt.templates) {
    for (const [src, side] of [
      [t.questionFormat, 'question'],
      [t.answerFormat, 'answer'],
    ] as const) {
      const r = templateRefs(src, side);
      r.shown.forEach((f) => shown.add(f));
      r.conditions.forEach((f) => cond.add(f));
    }
  }
  return new Set([...cond].filter((f) => !shown.has(f)));
}

function single<T>(set: Set<T>): T | undefined {
  return set.size === 1 ? [...set][0] : undefined;
}

/** Answer side without the question: `{{FrontSide}}` usually repeats it. */
function answerOnly(answer: Set<string>, question: string): Set<string> {
  return new Set([...answer].filter((f) => f !== question));
}

/**
 * Classifies a notetype. The basic pattern: template 0 shows exactly one field V on the question
 * and one other field R on the answer; an optional template 1 shows R and answers with V (also
 * inside a condition, like Anki's "optional reversed card"). More than two templates never match.
 */
export function classifyNotetype(nt: AnkiNotetype): NotetypeClass {
  if (nt.isImageOcclusion) return { kind: 'imageOcclusion' };
  const names = new Set(nt.fields.map((f) => f.name));
  if (ADDON_FIELDS.every((f) => names.has(f))) return { kind: 'imageOcclusionAddon' };
  const index = (name: string) => nt.fields.find((f) => f.name === name)?.ord;
  // Our own export (ADR 0021): front, back and an extra field, both extras on the answer.
  if (
    nt.kind !== 'cloze' &&
    nt.css.includes(EXPORT_CSS_MARKER) &&
    nt.fields.length >= 2 &&
    nt.templates.length >= 1 &&
    nt.templates.length <= 2
  ) {
    return { kind: 'basic', front: 0, back: 1, reverseTemplate: nt.templates.length === 2 };
  }

  if (nt.kind === 'cloze') {
    const t0 = nt.templates[0];
    const name = t0 ? templateRefs(t0.questionFormat, 'question').cloze[0] : undefined;
    const ord = name === undefined ? undefined : index(name);
    return ord === undefined
      ? { kind: 'fallback', reason: 'noClozeField' }
      : { kind: 'cloze', textField: ord };
  }

  const [t0, t1, ...rest] = nt.templates;
  if (!t0 || rest.length > 0) return { kind: 'fallback', reason: 'noPattern' };
  const v = single(templateRefs(t0.questionFormat, 'question').shown);
  if (v === undefined) return { kind: 'fallback', reason: 'noPattern' };
  const r = single(answerOnly(templateRefs(t0.answerFormat, 'answer').shown, v));
  if (r === undefined) return { kind: 'fallback', reason: 'noPattern' };
  if (t1) {
    const q1 = single(templateRefs(t1.questionFormat, 'question').shown);
    const a1 = single(answerOnly(templateRefs(t1.answerFormat, 'answer').shown, r));
    if (q1 !== r || a1 !== v) return { kind: 'fallback', reason: 'noPattern' };
  }
  const front = index(v);
  const back = index(r);
  if (front === undefined || back === undefined) return { kind: 'fallback', reason: 'noPattern' };
  return { kind: 'basic', front, back, reverseTemplate: t1 !== undefined };
}
