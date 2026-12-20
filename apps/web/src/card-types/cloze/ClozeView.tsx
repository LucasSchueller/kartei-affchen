import { useId, useMemo, useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { clozeType, type ClozeFields } from '@kartei/card-types';
import { insertCloze, mediaRefs, renderMarkdown } from '@kartei/content';
import { Icon } from '@kartei/ui';
import { MarkdownImageInput } from '../../media/MarkdownImageInput';
import { replaceMissingMedia } from '../../media/insert';
import { useMediaUrls } from '../../media/urls';
import { useResolveSource } from '../../sources/inline';
import type { CardTypeView, EditorProps } from '../types';
import { ClozeAllReview, isAllCard } from './ClozeAllReview';

const MODES = ['perCloze', 'single'] as const;

/** One hidden preview per generated card. */
function ClozePreview({ fields }: { fields: ClozeFields }) {
  const { t } = useTranslation();
  const ids = useMemo(() => mediaRefs(fields.text), [fields.text]);
  const { resolve, missing, fetching, canFetch } = useMediaUrls(ids);
  const resolveSource = useResolveSource();
  const label = t(canFetch ? 'media.unavailable' : 'media.missing');
  const loadingLabel = t('media.loading');
  const cards = useMemo(
    () =>
      clozeType.generateCards(fields).map((spec) => {
        const faces = clozeType.faces(fields, spec);
        const html = renderMarkdown(
          replaceMissingMedia(
            replaceMissingMedia(faces.front, fetching, `_${loadingLabel}_`),
            missing,
            `_${label}_`,
          ),
          {
            resolveMedia: resolve,
            resolveSource,
            ...(faces.cloze ? { cloze: { active: faces.cloze.active, reveal: false } } : {}),
          },
        );
        return { key: spec.key, ordinal: spec.ordinal, html };
      }),
    [fields, missing, fetching, label, loadingLabel, resolve, resolveSource],
  );
  if (cards.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="cloze-previews">
      {cards.map((card) => {
        const name = card.key === 'all' ? t('cardTypes.cloze.allCard') : `c${card.ordinal}`;
        return (
          <div
            key={card.key}
            role="group"
            aria-label={t('cardTypes.cloze.previewCard', { label: name })}
            className="ka-notice p-2"
          >
            <span className="text-sm text-secondary">{name}</span>
            <div className="markdown" dangerouslySetInnerHTML={{ __html: card.html }} />
          </div>
        );
      })}
    </div>
  );
}

function ClozeEditor({ fields, onChange, issues }: EditorProps<ClozeFields>) {
  const { t } = useTranslation();
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);

  const insert = (same: boolean): void => {
    const el = area.current;
    const start = el?.selectionStart ?? fields.text.length;
    const end = el?.selectionEnd ?? start;
    const next = insertCloze(fields.text, start, end, { same });
    onChange({ ...fields, text: next.text });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.selStart, next.selEnd);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyC') {
      e.preventDefault();
      insert(e.altKey);
    }
  };

  const invalid = (issues ?? []).some((i) => i.path === 'text');
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${id}-text`} className="font-medium">
          {t('cardTypes.cloze.text')}
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ka-btn ka-btn--secondary" onClick={() => insert(false)}>
            <Icon name="braces" size={16} />
            {t('cardTypes.cloze.insert')}
          </button>
          <button type="button" className="ka-btn ka-btn--secondary" onClick={() => insert(true)}>
            <Icon name="braces" size={16} />
            {t('cardTypes.cloze.insertSame')}
          </button>
        </div>
        <textarea
          ref={area}
          id={`${id}-text`}
          rows={5}
          value={fields.text}
          onChange={(e) => onChange({ ...fields, text: e.target.value })}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-help`}
          aria-invalid={invalid}
          className="ka-input"
        />
        <p id={`${id}-help`} className="text-sm text-secondary">
          {t('cardTypes.cloze.help', { example: '{{c1::Antwort::Hinweis}}' })}
        </p>
        <MarkdownImageInput
          textareaRef={area}
          value={fields.text}
          onValue={(text) => onChange({ ...fields, text })}
        />
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="font-medium">{t('cardTypes.cloze.mode')}</legend>
        {MODES.map((mode) => (
          <label key={mode} className="flex items-center gap-2">
            <input
              type="radio"
              name={`${id}-mode`}
              checked={fields.mode === mode}
              onChange={() => onChange({ ...fields, mode })}
            />
            {t(`cardTypes.cloze.modes.${mode}`)}
          </label>
        ))}
      </fieldset>
      <ClozePreview fields={fields} />
    </div>
  );
}

/** Single-gap cards use the default text view; only "all gaps in one card" opens gap by gap. */
export const clozeView: CardTypeView<ClozeFields> = {
  Editor: ClozeEditor,
  Review: ClozeAllReview,
  usesReview: isAllCard,
};
