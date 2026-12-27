import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MnemonicFields, MnemonicLetter } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { MarkdownField } from '../free-text/shared';
import { Issues, RowList } from '../shared/RowList';
import type { EditorProps } from '../types';

const base = 'cardTypes.mnemonic';

/** One row per letter of the word; blanks are skipped. */
function lettersOf(word: string): MnemonicLetter[] {
  return [...word.replace(/\s/g, '')].map((letter) => ({ id: newId(), letter, meaning: '' }));
}

/** Editor of the mnemonic: word, prompt and what each letter stands for. */
export function MnemonicEditor({ fields, onChange, issues }: EditorProps<MnemonicFields>) {
  const { t } = useTranslation();
  const id = useId();
  // Offered while no row has content, so nothing typed is ever thrown away.
  const untouched = fields.letters.every((l) => l.letter === '' && l.meaning === '');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-word`} className="font-medium">
          {t(`${base}.word`)}
        </label>
        <input
          id={`${id}-word`}
          type="text"
          value={fields.word}
          onChange={(e) => onChange({ ...fields, word: e.target.value })}
          className="ka-input"
        />
        <Issues issues={issues} path="word" />
        {untouched && fields.word.trim() !== '' && (
          <div>
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              onClick={() => onChange({ ...fields, letters: lettersOf(fields.word) })}
            >
              {t(`${base}.fromWord`)}
            </button>
          </div>
        )}
      </div>
      <MarkdownField
        name="prompt"
        i18nBase={base}
        value={fields.prompt}
        onValue={(prompt) => onChange({ ...fields, prompt })}
        issues={issues}
      />
      <RowList
        rows={fields.letters}
        onRows={(letters) => onChange({ ...fields, letters })}
        create={(): MnemonicLetter => ({ id: newId(), letter: '', meaning: '' })}
        i18nBase={`${base}.letters`}
        issues={issues}
        path="letters"
      >
        {(row, index, patch) => (
          <>
            <input
              type="text"
              value={row.letter}
              aria-label={t(`${base}.letter`, { n: index + 1 })}
              onChange={(e) => patch({ letter: e.target.value })}
              className="ka-input"
              style={{ maxWidth: '6rem' }}
            />
            <Issues issues={issues} path={`letters.${index}.letter`} />
            <textarea
              rows={2}
              value={row.meaning}
              aria-label={t(`${base}.meaning`, { n: index + 1 })}
              onChange={(e) => patch({ meaning: e.target.value })}
              className="ka-input"
            />
            <Issues issues={issues} path={`letters.${index}.meaning`} />
          </>
        )}
      </RowList>
    </div>
  );
}
