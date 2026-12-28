import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@kartei/ui';
import { QuietAction } from '../PageTitle';
import { logger } from '../errors/logger';
import { Field } from './AccountShell';
import type { ApiResult, MethodsView, PasskeyView } from './api';
import { failureText, oauthErrorText } from './errors';
import { formatDate } from './format';
import { navigateTo } from './navigation';
import { addPasskey, passkeysSupported } from './passkeys';
import { useReauth } from './reauth';
import type { ReauthRun } from './reauthRun';
import { openInBrowser } from '../platform/browserLogin';
import { IS_APP } from '../platform/shell';
import { useAccountContext } from './useAccount';

export type Notice = { ok: boolean; text: string } | null;

/** Number of ways left to sign in; the server refuses to go below one (409 `LAST_METHOD`). */
export function methodCount(methods: MethodsView): number {
  return (methods.password ? 1 : 0) + (methods.google.linked ? 1 : 0) + methods.passkeys.length;
}

/** "Anmeldewege": passkeys, Google and the password (as `children`) of the signed-in account. */
export function MethodsSection({
  methods,
  googleAvailable,
  returnedError,
  reload,
  children,
}: {
  methods: MethodsView | null;
  googleAvailable: boolean;
  /** Error code Google's round trip came back with, if any. */
  returnedError: string | null;
  reload: () => Promise<void>;
  /** The password form, which needs the same methods and sits inside this section. */
  children: (context: { run: ReauthRun; notify: (notice: Notice) => void }) => ReactNode;
}) {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [notice, setNotice] = useState<Notice>(
    returnedError === null ? null : { ok: false, text: oauthErrorText(t, returnedError) },
  );
  const { run, dialog } = useReauth({
    api,
    hasPassword: methods?.password ?? null,
    hasPasskey: (methods?.passkeys.length ?? 0) > 0,
  });

  const fail = (result: Extract<ApiResult<unknown>, { ok: false }>) =>
    setNotice({ ok: false, text: failureText(t, result) });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-semibold">{t('account.settings.methods.title')}</h3>
        <p className="text-sm text-muted">{t('account.settings.methods.intro')}</p>
      </div>
      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={notice.ok ? '' : 'ka-notice'}>
          {notice.text}
        </p>
      )}
      {dialog}
      {methods && (
        <>
          <PasskeyList
            methods={methods}
            run={run}
            reload={reload}
            setNotice={setNotice}
            fail={fail}
          />
          {(googleAvailable || methods.google.linked) && (
            <GoogleBox
              methods={methods}
              run={run}
              reload={reload}
              setNotice={setNotice}
              fail={fail}
            />
          )}
        </>
      )}
      {children({ run, notify: setNotice })}
    </section>
  );
}

interface BoxProps {
  methods: MethodsView;
  run: ReauthRun;
  reload: () => Promise<void>;
  setNotice: (n: Notice) => void;
  fail: (result: Extract<ApiResult<unknown>, { ok: false }>) => void;
}

function PasskeyList({ methods, run, reload, setNotice, fail }: BoxProps) {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const lastMethod = methodCount(methods) <= 1;

  const add = async () => {
    setBusy(true);
    setNotice(null);
    let outcome: Awaited<ReturnType<typeof addPasskey>> | null = null;
    // The ceremony is repeated after a confirmation, so it runs inside `run` as an ApiResult.
    const result = await run(async () => {
      outcome = await addPasskey(api, name);
      if (outcome.ok) return { ok: true as const, data: null };
      if (outcome.reason === 'server') return outcome.failure;
      return { ok: false as const, kind: 'network' as const };
    });
    setBusy(false);
    const done = outcome as Awaited<ReturnType<typeof addPasskey>> | null;
    if (result.ok) {
      setName('');
      setNotice({ ok: true, text: t('account.settings.methods.passkeys.added') });
      await reload();
    } else if (done && !done.ok && done.reason === 'server') {
      fail(done.failure);
    } else if (done && !done.ok && done.reason === 'duplicate') {
      setNotice({ ok: false, text: t('account.errors.passkey_duplicate') });
    } else if (done && !done.ok && done.reason !== 'cancelled') {
      setNotice({ ok: false, text: t('account.errors.passkey_browser') });
    }
  };

  const remove = async (id: string) => {
    setNotice(null);
    const result = await run(() => api.deletePasskey(id));
    if (result.ok) {
      setNotice({ ok: true, text: t('account.settings.methods.passkeys.removed') });
      await reload();
    } else fail(result);
  };

  const rename = async (id: string, newName: string): Promise<boolean> => {
    setNotice(null);
    const result = await api.renamePasskey(id, newName.trim());
    if (result.ok) {
      setNotice({ ok: true, text: t('account.settings.methods.passkeys.renamed') });
      await reload();
      return true;
    }
    fail(result);
    return false;
  };

  return (
    <div className="ka-glass flex flex-col gap-3 p-4">
      <h4 className="font-semibold">{t('account.settings.methods.passkeys.title')}</h4>
      <p className="text-sm text-muted">{t('account.settings.methods.passkeys.intro')}</p>
      {methods.passkeys.length === 0 ? (
        <p className="text-sm text-muted">{t('account.settings.methods.passkeys.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {methods.passkeys.map((p) => (
            <PasskeyRow
              key={p.id}
              passkey={p}
              removable={!lastMethod}
              onRemove={() => void remove(p.id)}
              onRename={rename}
            />
          ))}
        </ul>
      )}
      {lastMethod && methods.passkeys.length > 0 && (
        <p id="last-method-hint" className="text-sm text-muted">
          {t('account.errors.LAST_METHOD')}
        </p>
      )}
      {IS_APP && <InBrowser setNotice={setNotice} />}
      {!IS_APP && passkeysSupported() && (
        <div className="flex flex-col gap-3">
          <Field
            id="account-passkey-name"
            label={t('account.settings.methods.passkeys.nameLabel')}
            placeholder={t('account.settings.methods.passkeys.namePlaceholder')}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div>
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              disabled={busy}
              onClick={() => void add()}
            >
              {t('account.settings.methods.passkeys.add')}
            </button>
          </div>
        </div>
      )}
      {!IS_APP && !passkeysSupported() && (
        <p className="text-sm text-muted">{t('account.settings.methods.passkeys.unsupported')}</p>
      )}
    </div>
  );
}

/** The packaged app leaves passkeys and Google to the web app in the browser (ADR 0033). */
function InBrowser({ setNotice }: Pick<BoxProps, 'setNotice'>) {
  const { t } = useTranslation();
  const open = () => {
    openInBrowser('/konto').catch((e: unknown) => {
      logger.warn('opening the browser failed', { err: e });
      setNotice({ ok: false, text: t('account.appLogin.noBrowser') });
    });
  };
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-sm text-muted">{t('account.appLogin.methodsHint')}</p>
      <button type="button" className="ka-btn ka-btn--secondary" onClick={open}>
        {t('account.appLogin.openAccount')}
      </button>
    </div>
  );
}

function PasskeyRow({
  passkey,
  removable,
  onRemove,
  onRename,
}: {
  passkey: PasskeyView;
  removable: boolean;
  onRemove: () => void;
  onRename: (id: string, name: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(passkey.name);

  if (editing) {
    return (
      <li>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void onRename(passkey.id, value).then((ok) => {
              if (ok) setEditing(false);
            });
          }}
        >
          <Field
            id={`passkey-name-${passkey.id}`}
            label={t('account.settings.methods.passkeys.renameLabel')}
            required
            maxLength={60}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <div className="flex gap-2">
            <button type="submit" className="ka-btn ka-btn--primary">
              {t('account.settings.methods.passkeys.renameSave')}
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              onClick={() => setEditing(false)}
            >
              {t('account.settings.methods.passkeys.cancel')}
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 flex-col">
        <span className="font-medium">{passkey.name}</span>
        <span className="text-sm text-muted">
          {t('account.settings.methods.passkeys.addedOn', { date: formatDate(passkey.createdAt) })}
          {' · '}
          {t(
            passkey.backedUp
              ? 'account.settings.methods.passkeys.synced'
              : 'account.settings.methods.passkeys.deviceBound',
          )}
        </span>
      </span>
      <span className="flex flex-none">
        <QuietAction
          icon="edit"
          label={t('account.settings.methods.passkeys.renameNamed', { name: passkey.name })}
          onClick={() => {
            setValue(passkey.name);
            setEditing(true);
          }}
        />
        <button
          type="button"
          className="ka-btn ka-btn--quiet ka-btn--icon"
          aria-label={t('account.settings.methods.passkeys.removeNamed', { name: passkey.name })}
          title={t('account.settings.methods.passkeys.remove')}
          aria-describedby={removable ? undefined : 'last-method-hint'}
          disabled={!removable}
          onClick={onRemove}
        >
          <Icon name="trash" size={20} />
        </button>
      </span>
    </li>
  );
}

function GoogleBox({ methods, run, reload, setNotice, fail }: BoxProps) {
  const { t } = useTranslation();
  const { api } = useAccountContext();
  const [busy, setBusy] = useState(false);
  const linked = methods.google.linked;
  const lastMethod = methodCount(methods) <= 1;

  const link = async () => {
    setBusy(true);
    setNotice(null);
    const result = await run(() => api.googleStart({ mode: 'link', returnTo: '/konto' }));
    if (result.ok) {
      setNotice({ ok: true, text: t('account.settings.methods.google.redirecting') });
      navigateTo(result.data.url);
      return;
    }
    setBusy(false);
    fail(result);
  };

  const unlink = async () => {
    setBusy(true);
    setNotice(null);
    const result = await run(() => api.googleUnlink());
    setBusy(false);
    if (result.ok) {
      setNotice({ ok: true, text: t('account.settings.methods.google.unlinked') });
      await reload();
    } else fail(result);
  };

  return (
    <div className="ka-glass flex flex-col gap-3 p-4">
      <h4 className="font-semibold">{t('account.settings.methods.google.title')}</h4>
      <p className="text-sm text-muted">
        {linked
          ? methods.google.email
            ? t('account.settings.methods.google.linked', { email: methods.google.email })
            : t('account.settings.methods.google.linkedNoEmail')
          : t('account.settings.methods.google.notLinked')}
      </p>
      {linked && lastMethod && (
        <p id="last-google-hint" className="text-sm text-muted">
          {t('account.errors.LAST_METHOD')}
        </p>
      )}
      <div>
        {linked ? (
          <button
            type="button"
            className="ka-btn ka-btn--secondary"
            disabled={busy || lastMethod}
            aria-describedby={lastMethod ? 'last-google-hint' : undefined}
            onClick={() => void unlink()}
          >
            {t('account.settings.methods.google.unlink')}
          </button>
        ) : (
          <button
            type="button"
            className="ka-btn ka-btn--secondary"
            disabled={busy}
            onClick={() => void link()}
          >
            {t('account.settings.methods.google.link')}
          </button>
        )}
      </div>
    </div>
  );
}
