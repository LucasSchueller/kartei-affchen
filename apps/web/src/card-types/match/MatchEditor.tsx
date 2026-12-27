import { useRef, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { MatchFields, MatchPair } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';

const base = 'cardTypes.match';

const create = (): MatchPair => ({ id: newId(), left: '', right: '' });

/** Editor of the match card: prompt and the pairs. */
export function MatchEditor({ fields, onChange, issues }: EditorProps<MatchFields>) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const inputs = () => [
    ...(box.current?.querySelectorAll<HTMLTextAreaElement>('[data-testid="editor-row"] textarea') ??
      []),
  ];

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
    <div ref={box} className="ka-write-faces">
      <CardText
        label={t(`${base}.prompt`)}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
        path="prompt"
        look="question"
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
          <div className="ka-write-pair">
            {(['left', 'right'] as const).map((side) => (
              <CardText
                key={side}
                label={t(`${base}.${side}Text`, { n: index + 1 })}
                placeholder={t(`${base}.${side}Placeholder`)}
                value={pair[side]}
                onValue={(value) => patch({ [side]: value })}
                issues={issues}
                path={`pairs.${index}.${side}`}
                look={side === 'left' ? 'strong' : 'answer'}
                onKeyDown={onKeyDown}
              />
            ))}
          </div>
        )}
      </RowList>
      <p className="ka-keyboard-only text-sm text-muted">{t(`${base}.keysHint`)}</p>
    </div>
  );
}
