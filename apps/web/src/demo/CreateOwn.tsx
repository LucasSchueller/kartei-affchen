import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { deckPathOptions } from '../data/deckOptions';
import { useLive } from '../store/useLive';

/** From the example to an own card of the same type: pick a deck, then the editor opens. */
export function CreateOwn({ typeId }: { typeId: string }) {
  const { t } = useTranslation();
  const decks = useLive((s) => s.decks.list(), []);
  const options = useMemo(
    () => (decks.status === 'ready' ? deckPathOptions(decks.value.filter((d) => !d.archived)) : []),
    [decks],
  );
  const [chosen, setChosen] = useState('');
  if (decks.status !== 'ready') return null;
  const deckId = options.some((o) => o.id === chosen) ? chosen : options[0]?.id;
  return (
    <section className="ka-card flex flex-col gap-3 p-4">
      <h3 className="font-semibold">{t('demo.create.title')}</h3>
      {deckId === undefined ? (
        <>
          <p className="text-secondary">{t('demo.create.noDeck')}</p>
          <Link to="/decks" className="ka-btn ka-btn--secondary self-start">
            {t('demo.create.toDecks')}
          </Link>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1">
            {t('demo.create.deck')}
            <select className="ka-input" value={deckId} onChange={(e) => setChosen(e.target.value)}>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <Link
            to="/decks/$deckId/notes/new"
            params={{ deckId }}
            search={{ typ: typeId }}
            className="ka-btn ka-btn--secondary self-start"
          >
            {t('demo.create.action')}
          </Link>
        </>
      )}
    </section>
  );
}
