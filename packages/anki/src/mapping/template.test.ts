/** Template reading and rendering (ADR 0015 sections 2 and 4). */
import { describe, expect, it } from 'vitest';
import type { AnkiNotetype } from '../types.js';
import { classifyNotetype } from './classify.js';
import { renderTemplate, templateRefs } from './template.js';

const nt = (over: Partial<AnkiNotetype>): AnkiNotetype => ({
  id: 1,
  name: 'irgendwas',
  kind: 'standard',
  stockKind: null,
  isImageOcclusion: false,
  css: '',
  sortFieldIndex: 0,
  fields: [
    { ord: 0, name: 'A', sticky: false, rtl: false, description: '', tag: null },
    { ord: 1, name: 'B', sticky: false, rtl: false, description: '', tag: null },
  ],
  templates: [
    {
      ord: 0,
      name: 't',
      questionFormat: '{{A}}',
      answerFormat: '{{FrontSide}}<hr id=answer>{{B}}',
    },
  ],
  ...over,
});

describe('templateRefs', () => {
  it('counts conditions separately, skips FrontSide and the typing box on the question', () => {
    const q = templateRefs('{{#C}}{{A}}{{/C}}{{type:B}}{{FrontSide}}{{! comment}}', 'question');
    expect([...q.shown]).toEqual(['A']);
    expect([...q.conditions]).toEqual(['C']);
    expect(templateRefs('{{type:B}}', 'answer').shown.has('B')).toBe(true);
    expect(templateRefs('{{cloze:Text}}', 'question').cloze).toEqual(['Text']);
    expect(templateRefs('{{tts de_DE voices=x:A}}', 'question').shown.has('A')).toBe(true);
  });
});

describe('classifyNotetype', () => {
  it('detects a renamed basic type by structure', () => {
    expect(classifyNotetype(nt({ name: 'Mein Typ' }))).toEqual({
      kind: 'basic',
      front: 0,
      back: 1,
      reverseTemplate: false,
    });
  });
  it('accepts a second template that reverses, refuses one that does not', () => {
    const rev = { ord: 1, name: 'r', questionFormat: '{{B}}', answerFormat: '{{FrontSide}}{{A}}' };
    expect(classifyNotetype(nt({ templates: [...nt({}).templates, rev] }))).toMatchObject({
      kind: 'basic',
      reverseTemplate: true,
    });
    const other = { ...rev, answerFormat: '{{B}}' };
    expect(classifyNotetype(nt({ templates: [...nt({}).templates, other] }))).toMatchObject({
      kind: 'fallback',
    });
  });
  it('sends two fields on the question, or three templates, to the fallback', () => {
    expect(
      classifyNotetype(
        nt({
          templates: [{ ord: 0, name: 't', questionFormat: '{{A}} {{B}}', answerFormat: '{{B}}' }],
        }),
      ),
    ).toMatchObject({ kind: 'fallback' });
    const t = nt({}).templates[0]!;
    expect(
      classifyNotetype(nt({ templates: [t, { ...t, ord: 1 }, { ...t, ord: 2 }] })),
    ).toMatchObject({ kind: 'fallback' });
  });
  it('finds the cloze field from the template, and image occlusion before anything else', () => {
    const cloze = nt({
      kind: 'cloze',
      templates: [
        { ord: 0, name: 'c', questionFormat: '{{cloze:B}}', answerFormat: '{{cloze:B}}{{A}}' },
      ],
    });
    expect(classifyNotetype(cloze)).toEqual({ kind: 'cloze', textField: 1 });
    expect(classifyNotetype({ ...cloze, isImageOcclusion: true })).toEqual({
      kind: 'imageOcclusion',
    });
    expect(classifyNotetype(nt({ kind: 'cloze', templates: [] }))).toMatchObject({
      kind: 'fallback',
      reason: 'noClozeField',
    });
  });
});

describe('renderTemplate', () => {
  const fields = new Map([
    ['A', 'x<b>y</b>'],
    ['B', ''],
    ['C', '<br>'],
  ]);
  it('renders fields, sections, inverted sections and filters', () => {
    const ctx = { fields, tags: ['t1', 't2'], deck: 'P::K' };
    expect(renderTemplate('{{A}}|{{text:A}}|{{type:A}}|{{hint:A}}', ctx)).toBe(
      'x<b>y</b>|xy||x<b>y</b>',
    );
    expect(renderTemplate('{{#B}}nein{{/B}}{{^B}}ja{{/B}}{{#C}}leer{{/C}}', ctx)).toBe('ja');
    expect(renderTemplate('{{Tags}} {{Deck}} {{Subdeck}} {{Unbekannt}}', ctx)).toBe(
      't1 t2 P::K K ',
    );
    expect(renderTemplate('{{FrontSide}}+', { ...ctx, frontSide: 'Q' })).toBe('Q+');
  });
});
