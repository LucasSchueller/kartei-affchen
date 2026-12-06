import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AccountShell, Field } from './AccountShell';
import { DeleteAccountDialog, DeletionOutcome } from './DeleteAccountDialog';
import { MIN_PASSWORD_LENGTH, type SessionDevice, type SessionView } from './api';
import { failureText } from './errors';
import { formatDate } from './format';
import { useAccountContext } from './useAccount';

/** The server sends `null` for what it could not tell; the wording is ours. */
function deviceText(t: TFunction, d: SessionDevice): string {
  if (d.browser && d.system)
    return t('account.settings.sessions.deviceBoth', { browser: d.browser, system: d.system });
  if (d.browser) return t('account.settings.sessions.deviceBrowser', { browser: d.browser });
  if (d.system) return t('account.settings.sessions.deviceSystem', { system: d.system });
  return t('account.settings.sessions.deviceUnknown');
}

/** Account management: name, password, devices, deletion. Needs the server, never the learning UI. */
export function AccountSettings() {
  const { state } = useAccountContext();
  const { t } = useTranslation();
  // After the server deleted the account the page stays, whatever the sign-in state says.
  const [deleted, setDeleted] = useState<{ alsoLocal: boolean } | null>(null);
  if (deleted) {
    return (
      <AccountShell title={t('account.settings.delete.title')}>
        <DeletionOutcome alsoLocal={deleted.alsoLocal} />
      </AccountShell>
    );
  }
  if (state.status === 'unknown') return <p role="status">{t('store.loading')}</p>;
  if (state.status !== 'signedIn') {
    return <Navigate to="/einstellungen" replace />;
  }
  return (
    <AccountShell title={t('account.settings.title')}>
      <ProfileForm />
      <PasswordForm />
      <Sessions />
      <DeleteSection onDeleted={(alsoLocal) => setDeleted({ alsoLocal })} />
    </AccountShell>
  );
}

function ProfileForm() {
  const { t } = useTranslation();
  const { state, api, adopt } = useAccountContext();
  const current = state.status === 'signedIn' ? state.user : null;
  const [name, setName] = useState(current?.name ?? '');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!current) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const result = await api.updateProfile(name.trim());
    setBusy(false);
    if (result.ok) {
      adopt(result.data.user);
      setMessage({ ok: true, text: t('account.settings.profile.saved') });
    } else {
      setMessage({ ok: false, text: failureText(t, result) });
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="ka-glass flex flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('account.settings.profile.title')}</h3>
      <Field
        id="account-profile-name"
        label={t('account.name')}
        autoComplete="name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={message.ok ? '' : 'ka-notice'}>
          {message.text}
        </p>
      )}
      <div>
        <button type="submit" className="ka-btn ka-btn--secondary" disabled={busy}>
          {t('account.settings.profile.save')}
        </button>
      </div>
    </form>
  );
}

function PasswordForm() {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setMessage({
        ok: false,
        text: t('account.errors.passwordTooShort', { min: MIN_PASSWORD_LENGTH }),
      });
      return;
    }
    setBusy(true);
    const result = await api.changePassword(currentPassword, newPassword);
    setBusy(false);
    if (result.ok) {
      setCurrentPassword('');
      setNewPassword('');
      setMessage({ ok: true, text: t('account.settings.password.done') });
    } else {
      setMessage({ ok: false, text: failureText(t, result) });
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="ka-glass flex flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('account.settings.password.title')}</h3>
      <Field
        id="account-current-password"
        label={t('account.settings.password.current')}
        type="password"
        autoComplete="current-password"
        required
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
      />
      <Field
        id="account-change-password"
        label={t('account.newPassword')}
        hint={t('account.passwordHint', { min: MIN_PASSWORD_LENGTH })}
        type="password"
        autoComplete="new-password"
        required
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
      />
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={message.ok ? '' : 'ka-notice'}>
          {message.text}
        </p>
      )}
      <div>
        <button type="submit" className="ka-btn ka-btn--secondary" disabled={busy}>
          {t('account.settings.password.submit')}
        </button>
      </div>
    </form>
  );
}

function Sessions() {
  const { t } = useTranslation();
  const { api, signOut } = useAccountContext();
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await api.sessions();
    if (result.ok) {
      setSessions(result.data.sessions);
      setMessage(null);
    } else {
      setMessage(failureText(t, result));
    }
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (id: string) => {
    const result = await api.revokeSession(id);
    if (result.ok) await load();
    else setMessage(failureText(t, result));
  };

  const revokeAll = async () => {
    const result = await api.revokeAllSessions(true);
    // Signed out everywhere, this device included; local data stays untouched.
    if (result.ok) await signOut();
    else setMessage(failureText(t, result));
  };

  return (
    <section className="ka-glass flex flex-col gap-3 p-4">
      <h3 className="text-lg font-semibold">{t('account.settings.sessions.title')}</h3>
      <p className="text-sm text-muted">{t('account.settings.sessions.intro')}</p>
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {(sessions ?? []).map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">
                {deviceText(t, s.device)}
                {s.current && (
                  <span className="ml-2 text-sm text-muted">
                    {t('account.settings.sessions.current')}
                  </span>
                )}
              </span>
              <span className="text-sm text-muted">
                {t('account.settings.sessions.lastActive', { date: formatDate(s.lastActiveAt) })}
              </span>
            </span>
            {!s.current && (
              <button
                type="button"
                className="ka-btn ka-btn--secondary"
                aria-label={t('account.settings.sessions.signOutDeviceNamed', {
                  device: deviceText(t, s.device),
                })}
                onClick={() => void revoke(s.id)}
              >
                {t('account.settings.sessions.signOutDevice')}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div>
        <button type="button" className="ka-btn ka-btn--secondary" onClick={() => void revokeAll()}>
          {t('account.settings.sessions.signOutAll')}
        </button>
      </div>
    </section>
  );
}

function DeleteSection({ onDeleted }: { onDeleted: (alsoLocal: boolean) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-3">
      {open ? (
        <DeleteAccountDialog onClose={() => setOpen(false)} onDeleted={onDeleted} />
      ) : (
        <div>
          <button type="button" className="ka-btn ka-btn--danger" onClick={() => setOpen(true)}>
            {t('account.settings.delete.open')}
          </button>
        </div>
      )}
    </section>
  );
}
