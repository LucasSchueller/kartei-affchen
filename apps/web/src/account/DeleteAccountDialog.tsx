import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { Field } from './AccountShell';
import { failureText } from './errors';
import { clearAccountTraces, deleteLocalData, localDataHooks } from './localData';
import { useAccountContext } from './useAccount';

/**
 * Account deletion (ADR 0012 section 6). Local data is touched only after the server answered
 * 204, and only if "Auch hier löschen" is ticked (default: off, it may be the last copy).
 */
export function DeleteAccountDialog({
  onClose,
  onDeleted,
}: {
  onClose: () => void;
  /** The server confirmed (204); the caller shows the outcome and, if asked, wipes local data. */
  onDeleted: (alsoLocal: boolean) => void;
}) {
  const { t } = useTranslation();
  const { api, signOut } = useAccountContext();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [alsoLocal, setAlsoLocal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const word = t('account.settings.delete.confirmWord');
  const ready = password.length > 0 && confirm.trim().toLowerCase() === word.toLowerCase();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setMessage(null);
    const result = await api.deleteAccount(password);
    if (!result.ok) {
      // Nothing was deleted on the server, so nothing is deleted here either.
      setBusy(false);
      setMessage(failureText(t, result));
      return;
    }
    // The caller must show the outcome first: once the sign-in state flips to signed out, the
    // settings page redirects and would lose it (found by e2e/konten.spec.ts against the image).
    onDeleted(alsoLocal);
    await signOut(); // the session is gone on the server; this clears the display copy
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="account-delete-title"
      className="ka-dialog max-w-none"
    >
      <h3 id="account-delete-title" className="text-lg font-semibold">
        {t('account.settings.delete.title')}
      </h3>
      <p>{t('account.settings.delete.warning')}</p>
      <p className="ka-notice">{t('account.settings.delete.backup')}</p>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <Field
          id="account-delete-password"
          label={t('account.settings.delete.password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          id="account-delete-confirm"
          label={t('account.settings.delete.confirmLabel', { word })}
          autoComplete="off"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <div className="flex items-start gap-2">
          <input
            id="account-delete-local"
            type="checkbox"
            checked={alsoLocal}
            onChange={(e) => setAlsoLocal(e.target.checked)}
            aria-describedby="account-delete-local-hint"
            className="mt-1"
          />
          <div className="flex flex-col">
            <label htmlFor="account-delete-local" className="font-medium">
              {t('account.settings.delete.alsoLocal')}
            </label>
            <span id="account-delete-local-hint" className="text-sm text-muted">
              {t('account.settings.delete.alsoLocalHint')}
            </span>
          </div>
        </div>
        {message && (
          <p role="alert" className="ka-notice">
            {message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus onClick={onClose} className="ka-btn ka-btn--secondary">
            {t('account.settings.delete.cancel')}
          </button>
          <button type="submit" disabled={!ready || busy} className="ka-btn ka-btn--danger">
            {t('account.settings.delete.submit')}
          </button>
        </div>
      </form>
    </div>
  );
}

type Wipe = 'running' | 'blocked' | 'failed' | 'done';

/**
 * What follows a deleted account: a short confirmation and, if "Auch hier löschen" was ticked,
 * the local wipe with calm feedback when another tab blocks it or the browser refuses.
 */
export function DeletionOutcome({ alsoLocal }: { alsoLocal: boolean }) {
  const { t } = useTranslation();
  const store = useStore();
  const [wipe, setWipe] = useState<Wipe>(alsoLocal ? 'running' : 'done');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!alsoLocal) return;
    let live = true;
    setWipe('running');
    deleteLocalData(store, { onBlocked: () => live && setWipe('blocked') }).then(
      () => {
        clearAccountTraces();
        if (live) setWipe('done');
      },
      (e: unknown) => {
        logger.error('local data not deleted', { err: e });
        if (live) setWipe('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [alsoLocal, store, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return (
    <div className="flex flex-col gap-3">
      {wipe === 'running' && <p role="status">{t('account.settings.delete.wiping')}</p>}
      {wipe === 'blocked' && (
        <p role="status" className="ka-notice">
          {t('account.settings.delete.blocked')}
        </p>
      )}
      {wipe === 'failed' && (
        <>
          <p role="alert" className="ka-notice">
            {t('account.settings.delete.wipeFailed')}
          </p>
          <div>
            <button type="button" className="ka-btn ka-btn--secondary" onClick={retry}>
              {t('account.settings.delete.retry')}
            </button>
          </div>
        </>
      )}
      {wipe === 'done' && (
        <>
          <p role="status">
            {t(alsoLocal ? 'account.settings.delete.doneWiped' : 'account.settings.delete.done')}
          </p>
          {alsoLocal && (
            <div>
              <button
                type="button"
                className="ka-btn ka-btn--primary"
                onClick={() => localDataHooks.reload()}
              >
                {t('account.settings.delete.restart')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
