import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccountShell, Field } from '../account/AccountShell';
import type { AdminUserView, ApiResult, InvitationView } from '../account/api';
import { failureText } from '../account/errors';
import { formatDate } from '../account/format';
import { useAccountContext } from '../account/useAccount';
import { IssuedLink } from './IssuedLink';

/** Admin area. The server decides on rights; this page only hides what a non-admin cannot use. */
export function AdminPage() {
  const { state } = useAccountContext();
  const { t } = useTranslation();
  if (state.status === 'unknown') return <p role="status">{t('store.loading')}</p>;
  if (state.status !== 'signedIn' || !state.user.isAdmin) {
    return <Navigate to="/einstellungen" replace />;
  }
  return (
    <AccountShell title={t('admin.title')}>
      <Invitations />
      <Users />
    </AccountShell>
  );
}

type Action = () => Promise<ApiResult<null>>;

interface Issued {
  key: string;
  label: string;
  link: string | null;
  mailedText: string;
}

function Invitations() {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [list, setList] = useState<InvitationView[] | null>(null);
  const [email, setEmail] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await api.admin.invitations();
    if (result.ok) setList(result.data.invitations);
    else setMessage(failureText(t, result));
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const show = (invitationEmail: string, link: string | null) =>
    setIssued({
      key: `${invitationEmail}-${Date.now()}`,
      label: t('admin.invitations.linkReady', { email: invitationEmail }),
      link,
      mailedText: t('admin.invitations.mailed'),
    });

  const invite = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const result = await api.admin.invite(email.trim());
    setBusy(false);
    if (result.ok) {
      show(result.data.invitation.email, result.data.link);
      setEmail('');
      await load();
    } else {
      setMessage(failureText(t, result));
    }
  };

  const renew = async (id: string) => {
    setMessage(null);
    const result = await api.admin.renewInvitation(id);
    if (result.ok) {
      show(result.data.invitation.email, result.data.link);
      await load();
    } else {
      setMessage(failureText(t, result));
    }
  };

  const revoke = async (id: string) => {
    setMessage(null);
    const result = await api.admin.revokeInvitation(id);
    if (result.ok) await load();
    else setMessage(failureText(t, result));
  };

  return (
    <section className="ka-glass flex flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('admin.invitations.title')}</h3>
      <form onSubmit={(e) => void invite(e)} className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Field
            id="admin-invite-email"
            label={t('admin.invitations.email')}
            type="email"
            autoComplete="off"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <button type="submit" className="ka-btn ka-btn--primary" disabled={busy}>
          {t('admin.invitations.invite')}
        </button>
      </form>
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      {issued &&
        (issued.link ? (
          <IssuedLink key={issued.key} label={issued.label} link={issued.link} />
        ) : (
          <p role="status" className="ka-notice">
            {issued.mailedText}
          </p>
        ))}
      {list !== null && list.length === 0 && (
        <p className="text-sm text-muted">{t('admin.invitations.empty')}</p>
      )}
      <ul className="flex flex-col gap-3">
        {(list ?? []).map((inv) => (
          <li key={inv.id} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{inv.email}</span>
              <span className="text-sm text-muted">
                {t(`admin.invitations.status.${inv.status}`)}
                {inv.status === 'open' &&
                  ` · ${t('admin.invitations.expires', { date: formatDate(inv.expiresAt) })}`}
              </span>
            </span>
            <span className="flex gap-2">
              {(inv.status === 'open' || inv.status === 'expired') && (
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  aria-label={t('admin.invitations.renewFor', { email: inv.email })}
                  onClick={() => void renew(inv.id)}
                >
                  {t('admin.invitations.renew')}
                </button>
              )}
              {inv.status === 'open' && (
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  aria-label={t('admin.invitations.revokeFor', { email: inv.email })}
                  onClick={() => void revoke(inv.id)}
                >
                  {t('admin.invitations.revoke')}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Users() {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [users, setUsers] = useState<AdminUserView[] | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await api.admin.users();
    if (result.ok) setUsers(result.data.users);
    else setMessage(failureText(t, result));
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetLink = async (user: AdminUserView) => {
    setMessage(null);
    setNotice(null);
    const result = await api.admin.resetLink(user.id);
    if (result.ok) {
      setIssued({
        key: `${user.id}-${Date.now()}`,
        label: t('admin.users.resetReady', { name: user.name }),
        link: result.data.link,
        mailedText: t('admin.users.resetMailed'),
      });
    } else {
      setMessage(failureText(t, result));
    }
  };

  const simple = async (run: Action, done: string) => {
    setMessage(null);
    setIssued(null);
    const result = await run();
    if (result.ok) {
      setNotice(done);
      await load();
    } else {
      setMessage(failureText(t, result));
    }
  };

  return (
    <section className="ka-glass flex flex-col gap-4 p-4">
      <h3 className="text-lg font-semibold">{t('admin.users.title')}</h3>
      {message && (
        <p role="alert" className="ka-notice">
          {message}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {issued &&
        (issued.link ? (
          <IssuedLink key={issued.key} label={issued.label} link={issued.link} />
        ) : (
          <p role="status" className="ka-notice">
            {issued.mailedText}
          </p>
        ))}
      {users !== null && users.length === 0 && (
        <p className="text-sm text-muted">{t('admin.users.empty')}</p>
      )}
      <ul className="flex flex-col gap-4">
        {(users ?? []).map((u) => (
          <li key={u.id} className="flex flex-col gap-2">
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">
                {u.name}
                {u.locked && (
                  <span className="ka-notice ml-2 px-2 py-0.5 text-sm">
                    {t('admin.users.locked')}
                  </span>
                )}
              </span>
              <span className="truncate text-sm text-muted">{u.email}</span>
              <span className="text-sm text-muted">
                {t('admin.users.sessions', { count: u.sessions })}
                {' · '}
                {u.lastActiveAt
                  ? t('admin.users.lastActive', { date: formatDate(u.lastActiveAt) })
                  : t('admin.users.never')}
              </span>
            </span>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                className="ka-btn ka-btn--secondary"
                aria-label={t('admin.users.resetLinkFor', { name: u.name })}
                onClick={() => void resetLink(u)}
              >
                {t('admin.users.resetLink')}
              </button>
              <button
                type="button"
                className="ka-btn ka-btn--secondary"
                aria-label={t('admin.users.revokeSessionsFor', { name: u.name })}
                onClick={() =>
                  void simple(
                    () => api.admin.revokeUserSessions(u.id),
                    t('admin.users.sessionsEnded', { name: u.name }),
                  )
                }
              >
                {t('admin.users.revokeSessions')}
              </button>
              {u.locked && (
                <button
                  type="button"
                  className="ka-btn ka-btn--secondary"
                  aria-label={t('admin.users.unlockFor', { name: u.name })}
                  onClick={() =>
                    void simple(
                      () => api.admin.unlock(u.id),
                      t('admin.users.unlocked', { name: u.name }),
                    )
                  }
                >
                  {t('admin.users.unlock')}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
