import { useTranslation } from 'react-i18next';
import type { MatchFields, MatchPair } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { MarkdownField } from '../free-text/shared';
import { Issues, RowList } from '../shared/RowList';
import type { EditorProps } from '../types';

const base = 'cardTypes.match';

/** Editor of the match card: prompt and the pairs. */
export function MatchEditor({ fields, onChange, issues }: EditorProps<MatchFields>) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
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
        create={(): MatchPair => ({ id: newId(), left: '', right: '' })}
        i18nBase={`${base}.pairs`}
        issues={issues}
        path="pairs"
      >
        {(pair, index, patch) => (
          <>
            {(['left', 'right'] as const).map((side) => (
              <div key={side} className="flex flex-col gap-1">
                <input
                  type="text"
                  value={pair[side]}
                  aria-label={t(`${base}.${side}Text`, { n: index + 1 })}
                  placeholder={t(`${base}.${side}Placeholder`)}
                  onChange={(e) => patch({ [side]: e.target.value })}
                  className="ka-input"
                />
                <Issues issues={issues} path={`pairs.${index}.${side}`} />
              </div>
            ))}
          </>
        )}
      </RowList>
    </div>
  );
}
