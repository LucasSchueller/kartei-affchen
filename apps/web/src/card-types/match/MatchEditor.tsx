import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { MatchFields, MatchPair } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { MarkdownField } from '../free-text/shared';
import { Issues, RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import './match.css';

const base = 'cardTypes.match';

const create = (): MatchPair => ({ id: newId(), left: '', right: '' });

/** Editor of the match card: prompt and the pairs. */
export function MatchEditor({ fields, onChange, issues }: EditorProps<MatchFields>) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const inputs = () => [
    ...(box.current?.querySelectorAll<HTMLTextAreaElement>('[data-pair-field]') ?? []),
  ];

  // Browsers without `field-sizing` need the height set by hand.
  useLayoutEffect(() => {
    if (window.CSS?.supports?.('field-sizing', 'content')) return;
    for (const input of inputs()) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight + 2}px`;
    }
  }, [fields.pairs]);

  // Enter goes on to the next field, so a list of pairs can be typed in one go. Shift and Enter
  // still breaks the line.
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey) return;
    if (e.nativeEvent.isComposing) return;
    e.preventDefault();
    const at = inputs().indexOf(e.currentTarget);
    if (at === inputs().length - 1) {
      if (e.currentTarget.value.trim() === '') return;
      flushSync(() => onChange({ ...fields, pairs: [...fields.pairs, create()] }));
    }
    inputs()[at + 1]?.focus();
  }

  return (
    <div ref={box} className="flex flex-col gap-4">
      <MarkdownField
        name="prompt"
        i18nBase={base}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
      />
      <RowList
        rows={fields.pairs}
        onRows={(pairs) => onChange({ ...fields, pairs })}
        create={create}
        i18nBase={`${base}.pairs`}
        issues={issues}
        path="pairs"
      >
        {(pair, index, patch) => (
          <div className="grid gap-2 sm:grid-cols-[2fr_3fr]">
            {(['left', 'right'] as const).map((side) => (
              <div key={side} className="flex min-w-0 flex-col gap-1">
                <textarea
                  rows={1}
                  value={pair[side]}
                  data-pair-field=""
                  aria-label={t(`${base}.${side}Text`, { n: index + 1 })}
                  placeholder={t(`${base}.${side}Placeholder`)}
                  aria-invalid={
                    issues.some((i) => i.path === `pairs.${index}.${side}`) || undefined
                  }
                  onChange={(e) => patch({ [side]: e.target.value })}
                  onKeyDown={onKeyDown}
                  className={`ka-input ka-match-input ${side === 'left' ? 'font-semibold' : ''}`}
                />
                <Issues issues={issues} path={`pairs.${index}.${side}`} />
              </div>
            ))}
          </div>
        )}
      </RowList>
      <p className="ka-keyboard-only text-sm text-muted">{t(`${base}.keysHint`)}</p>
    </div>
  );
}
