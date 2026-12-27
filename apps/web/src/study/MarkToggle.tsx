import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isMarked, type Id } from '@kartei/core';
import { inOpenMenu, isTyping } from '../a11y/keys';
import { setMarked } from '../browser/actions';
import { MarkButton } from '../browser/MarkButton';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';

const MARK_KEY = 'm';

/** Marks the running card, also with the key `m`. The session and the schedule go on unchanged. */
export function MarkToggle({ cardId }: { cardId: Id }) {
  const { t } = useTranslation();
  const store = useStore();
  const card = useLive((s) => s.cards.get(cardId), [cardId]);
  const marked = card.status === 'ready' && card.value ? isMarked(card.value) : undefined;
  const saving = useRef(false);
  const [failed, setFailed] = useState(false);

  const toggle = useCallback(async () => {
    if (marked === undefined || saving.current) return;
    saving.current = true;
    setFailed(false);
    const result = await setMarked(store, [cardId], !marked);
    saving.current = false;
    if (result.error !== undefined) setFailed(true);
  }, [store, cardId, marked]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.defaultPrevented || isTyping(e.target) || inOpenMenu(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() !== MARK_KEY) return;
      e.preventDefault();
      void toggle();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  return (
    <div className="relative">
      <MarkButton
        marked={marked ?? false}
        disabled={marked === undefined}
        onToggle={() => void toggle()}
      />
      {failed && (
        <p role="alert" className="ka-menu w-64 text-sm text-danger">
          {t('mark.failed')}
        </p>
      )}
    </div>
  );
}
