import { useTranslation } from 'react-i18next';
import type { MnemonicFields, MnemonicLetter } from '@kartei/card-types';
import { newId } from '@kartei/core';
import { RowList } from '../shared/RowList';
import type { EditorProps } from '../types';
import { CardText } from '../writing/CardText';

const base = 'cardTypes.mnemonic';

/** One row per letter of the word; blanks are skipped. */
function lettersOf(word: string): MnemonicLetter[] {
  return [...word.replace(/\s/g, '')].map((letter) => ({ id: newId(), letter, meaning: '' }));
}

/** Editor of the mnemonic: word, prompt and what each letter stands for. */
export function MnemonicEditor({ fields, onChange, issues }: EditorProps<MnemonicFields>) {
  const { t } = useTranslation();
  // Offered while no row has content, so nothing typed is ever thrown away.
  const untouched = fields.letters.every((l) => l.letter === '' && l.meaning === '');
  return (
    <div className="ka-write-faces">
      <div className="flex flex-col gap-3">
        <CardText
          label={t(`${base}.word`)}
          value={fields.word}
          onValue={(word) => onChange({ ...fields, word })}
          issues={issues}
          path="word"
          look="question"
          single
          plain
        />
        <CardText
          label={t(`${base}.prompt`)}
          value={fields.prompt}
          onValue={(prompt) => onChange({ ...fields, prompt })}
          issues={issues}
          path="prompt"
        />
        {untouched && fields.word.trim() !== '' && (
          <button
            type="button"
            className="ka-btn ka-btn--secondary self-start"
            onClick={() => onChange({ ...fields, letters: lettersOf(fields.word) })}
          >
            {t(`${base}.fromWord`)}
          </button>
        )}
      </div>
      <RowList
        rows={fields.letters}
        onRows={(letters) => onChange({ ...fields, letters })}
        create={(): MnemonicLetter => ({ id: newId(), letter: '', meaning: '' })}
        i18nBase={`${base}.letters`}
        issues={issues}
        path="letters"
        lead={(row, index, patch) => (
          <div className="ka-write-letter">
            <CardText
              label={t(`${base}.letter`, { n: index + 1 })}
              placeholder={t(`${base}.letterShort`)}
              value={row.letter}
              onValue={(letter) => patch({ letter })}
              issues={issues}
              path={`letters.${index}.letter`}
              look="strong"
              single
              plain
            />
          </div>
        )}
      >
        {(row, index, patch) => (
          <CardText
            label={t(`${base}.meaning`, { n: index + 1 })}
            placeholder={t(`${base}.meaningShort`)}
            value={row.meaning}
            onValue={(meaning) => patch({ meaning })}
            issues={issues}
            path={`letters.${index}.meaning`}
          />
        )}
      </RowList>
    </div>
  );
}
