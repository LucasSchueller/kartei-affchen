import { useCallback, useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { isTyping } from '../a11y/keys';
import { Icon, type IconName } from '@kartei/ui';
import { isLeech } from '@kartei/core';
import type { SessionController, StudyEntry } from '@kartei/session';

const SUSPEND_KEY = 's';
const BURY_KEY = 'b';

function MenuItem({
  icon,
  label,
  shortcut,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  shortcut: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="ka-menu__item w-full text-left"
      onClick={onClick}
    >
      <Icon name={icon} size={20} />
      <span className="flex-1">{label}</span>
      <kbd aria-hidden="true" className="hidden text-xs text-muted md:inline">
        {shortcut.toUpperCase()}
      </kbd>
    </button>
  );
}

/** "Card" menu of the running card (suspend, bury, edit) with the keys `s` and `b`. */
export function CardMenu({
  controller,
  entry,
  disabled,
  onSetAside,
}: {
  controller: SessionController;
  entry: StudyEntry;
  disabled: boolean;
  /** Undo also takes back setting a card aside, so the page must know about it. */
  onSetAside: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const setAside = useCallback(
    async (action: 'suspend' | 'bury') => {
      const done = await (action === 'suspend'
        ? controller.suspendCurrent()
        : controller.buryCurrent());
      if (done) onSetAside();
    },
    [controller, onSetAside],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target;
      if (isTyping(target)) return;
      // A held key must not set aside one card after the other.
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const live = controller.getState();
      if (live.status !== 'active' || live.saveError !== null) return;
      const key = e.key.toLowerCase();
      if (key !== SUSPEND_KEY && key !== BURY_KEY) return;
      e.preventDefault();
      void setAside(key === SUSPEND_KEY ? 'suspend' : 'bury');
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controller, setAside]);

  return (
    <div
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
      onBlur={(e) => {
        // Closes when the focus leaves the menu (tab or a click elsewhere).
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        className="ka-btn ka-btn--glass ka-btn--compact"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" size={16} />
        {t('study.cardMenu.label')}
      </button>
      {open && (
        <div
          role="group"
          aria-label={t('study.cardMenu.label')}
          className="ka-menu min-w-[min(16rem,90vw)]"
        >
          <MenuItem
            icon="eyeOff"
            label={t('study.cardMenu.suspend')}
            shortcut={SUSPEND_KEY}
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              void setAside('suspend');
            }}
          />
          <MenuItem
            icon="clock"
            label={t('study.cardMenu.bury')}
            shortcut={BURY_KEY}
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              void setAside('bury');
            }}
          />
          <Link to="/notes/$noteId" params={{ noteId: entry.note.id }} className="ka-menu__item">
            <Icon name="edit" size={20} />
            {t('study.cardMenu.edit')}
          </Link>
        </div>
      )}
    </div>
  );
}

/** Calm hint below a revealed card that keeps failing (concept 4.8). */
export function LeechHint({ entry }: { entry: StudyEntry }) {
  const { t } = useTranslation();
  if (!isLeech(entry.card)) return null;
  return (
    <p className="ka-notice">
      {t('study.leech.hint')}{' '}
      <Link to="/notes/$noteId" params={{ noteId: entry.note.id }} className="ka-link">
        {t('study.leech.edit')}
      </Link>
    </p>
  );
}
