import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  acceptProposal,
  findSibling,
  isUsable,
  ProposalPayloadSchema,
  type AcceptResult,
  type AcceptTarget,
  type ProposalNote,
  type ProposalPayload,
  type ProposalSource,
} from '@kartei/connector';
import { generateCardsChecked, parseFields } from '@kartei/card-types';
import { renderMarkdown } from '@kartei/content';
import type { Deck, Id } from '@kartei/core';
import type { ApiResult } from '../account/api';
import { failureText } from '../account/errors';
import { useAccountContext } from '../account/useAccount';
import { TagList } from '../notes/TagList';
import { cardTypeRegistry } from '../card-types/registry';
import { deckPathOptions } from '../data/deckOptions';
import { ActionErrorNotice } from '../errors/ActionErrorNotice';
import { useAction } from '../errors/useAction';
import { requestPersistenceOnce } from '../offline/persist';
import { webUrl } from '../sources/webUrl';
import { HeaderBack } from '../HeaderBack';
import { usePageTitle } from '../pageTitle';
import { useStore } from '../store/StoreProvider';
import { useLive } from '../store/useLive';
import { useSync } from '../sync/useSync';
import type { ProposalSummary } from './api';

type Loaded = ProposalSummary & { payload: ProposalPayload };
type Failure = Extract<ApiResult<unknown>, { ok: false }>;
const NEW = 'new';
const NO_DECKS: readonly Deck[] = [];

/** One proposal of Claude: look through the cards, choose, accept or reject. */
export function ProposalPage() {
  const { proposalId } = useParams({ from: '/vorschlaege/$proposalId' });
  const { state } = useAccountContext();
  const accountId = state.status === 'signedIn' ? state.user.id : null;
  // Nothing of one account or proposal may stay on screen for the next.
  return (
    <ProposalView
      key={`${accountId ?? ''}/${proposalId}`}
      accountId={accountId}
      proposalId={proposalId}
    />
  );
}

function ProposalView({ accountId, proposalId }: { accountId: Id | null; proposalId: string }) {
  const { t } = useTranslation();
  const { state, api } = useAccountContext();
  const [proposal, setProposal] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  usePageTitle(proposal?.title ?? t('connector.proposals.title'));

  useEffect(() => {
    if (accountId === null) return;
    let live = true;
    void api.connector.proposal(accountId, proposalId).then((result) => {
      if (!live) return;
      if (!result.ok) {
        setFailure(
          result.kind === 'http' && result.status === 404
            ? t('connector.proposal.gone')
            : failureText(t, result),
        );
        return;
      }
      const payload = ProposalPayloadSchema.safeParse(result.data.payload);
      if (payload.success) setProposal({ ...result.data, payload: payload.data });
      else setFailure(t('connector.proposal.unreadable'));
    });
    return () => {
      live = false;
    };
  }, [accountId, api, proposalId, t]);

  return (
    <section className="flex flex-col gap-5">
      <HeaderBack to="/vorschlaege" label={t('connector.proposal.back')} />
      {state.status === 'signedOut' && (
        <p className="ka-notice">
          {t('connector.settings.needsAccount')}{' '}
          <Link to="/anmelden" className="ka-link">
            {t('account.signIn.title')}
          </Link>
        </p>
      )}
      {failure !== null && (
        <p role="alert" className="ka-notice">
          {failure}
        </p>
      )}
      {proposal && accountId !== null && (
        <Review key={proposal.id} proposal={proposal} accountId={accountId} />
      )}
    </section>
  );
}

function Review({ proposal, accountId }: { proposal: Loaded; accountId: Id }) {
  const { t } = useTranslation();
  const store = useStore();
  const { api } = useAccountContext();
  const { view } = useSync();
  const { payload } = proposal;
  const { error, runOnce, busy } = useAction('connector');
  const live = useLive((s) => s.decks.list(), []);
  const decks = live.status === 'ready' ? live.value : NO_DECKS;
  const options = useMemo(() => deckPathOptions(decks.filter((d) => !d.archived)), [decks]);

  const usable = useMemo(
    () => payload.notes.filter((n) => isUsable(n, cardTypeRegistry)),
    [payload],
  );
  const [excluded, setExcluded] = useState<ReadonlySet<Id>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [status, setStatus] = useState(proposal.status);
  const [done, setDone] = useState<AcceptResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Suggested deck, unless it is gone or a deck of that name exists by now.
  const wanted = payload.deck;
  const sibling =
    wanted?.kind === 'new' ? findSibling(decks, wanted.parentId, wanted.name) : undefined;
  const offersNew = wanted?.kind === 'new' && !sibling;
  const suggested = wanted?.kind === 'new' ? (sibling?.id ?? NEW) : (wanted?.id ?? '');
  const choice = picked ?? suggested;
  const target: AcceptTarget | null =
    choice === NEW
      ? offersNew
        ? 'new'
        : null
      : options.some((o) => o.id === choice)
        ? { deckId: choice }
        : null;

  const chosen = usable.filter((n) => !excluded.has(n.id));
  // The cards would land in the data of another account on this device.
  const mismatch = view?.status === 'accountMismatch';

  /** Tells the server; if another device was faster, its decision is the one to show. */
  const decide = async (
    decision: 'accepted' | 'rejected',
    acceptedCount: number,
  ): Promise<Failure | null> => {
    const result = await api.connector.decide(accountId, proposal.id, {
      status: decision,
      acceptedCount,
    });
    if (result.ok) {
      setStatus(decision);
      return null;
    }
    if (result.kind !== 'http' || result.error !== 'already_decided') return result;
    const current = await api.connector.proposal(accountId, proposal.id);
    if (!current.ok) return current;
    setStatus(current.data.status);
    return null;
  };

  const accept = () =>
    runOnce(async () => {
      if (target === null) return;
      setNotice(null);
      // The live status above changes with every sync cycle; the stored owner does not.
      // Without an owner (never synced) the data belongs to nobody else.
      const owner = (await store.sync.getState())?.accountId ?? null;
      if (owner !== null && owner !== accountId) {
        setNotice(t('connector.proposal.mismatch'));
        return;
      }
      const res = await acceptProposal(store, cardTypeRegistry, payload, {
        target,
        noteIds: new Set(chosen.map((n) => n.id)),
      });
      setDone(res);
      void requestPersistenceOnce();
      const failure = await decide('accepted', res.added);
      // The cards are safe on this device; telling the server can be repeated without harm.
      if (failure) setNotice(t('connector.proposal.addedNotTold'));
    });
  const reject = () =>
    runOnce(async () => {
      setNotice(null);
      const failure = await decide('rejected', 0);
      if (failure) setNotice(failureText(t, failure));
    });

  const toggle = (id: Id, on: boolean) => {
    const next = new Set(excluded);
    if (on) next.delete(id);
    else next.add(id);
    setExcluded(next);
  };

  const open = status === 'open';
  return (
    <>
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold">{proposal.title}</h2>
        {open && <p className="text-secondary">{t('connector.proposal.intro')}</p>}
      </div>
      {done && (
        <div role="status" className="ka-notice flex flex-wrap items-center justify-between gap-2">
          <span>
            {t('connector.proposal.added', { count: done.added })}
            {done.deleted > 0 && ` ${t('connector.proposal.deleted', { count: done.deleted })}`}
          </span>
          {done.deckId !== null && (
            <Link
              to="/decks/$deckId"
              params={{ deckId: done.deckId }}
              className="ka-btn ka-btn--secondary ka-btn--compact"
            >
              {t('connector.proposal.toDeck')}
            </Link>
          )}
        </div>
      )}
      {!open && !done && (
        <p role="status" className="ka-notice">
          {t(`connector.proposal.already.${status}`)}
        </p>
      )}
      {notice !== null && (
        <p role="alert" className="ka-notice">
          {notice}
        </p>
      )}
      <ActionErrorNotice error={error} lead={t('connector.proposal.failed')} />
      {mismatch && <p className="ka-notice">{t('connector.proposal.mismatch')}</p>}
      {usable.length < payload.notes.length && (
        <p className="ka-notice">
          {t('connector.proposal.unsupported', { count: payload.notes.length - usable.length })}
        </p>
      )}
      {open && (
        <div className="ka-card flex flex-col gap-4 p-4">
          <label className="flex flex-col gap-1">
            <span className="font-medium">{t('connector.proposal.deck')}</span>
            <select
              className="ka-input"
              value={target === null ? '' : choice}
              onChange={(e) => setPicked(e.target.value)}
            >
              {target === null && <option value="">{t('connector.proposal.pickDeck')}</option>}
              {offersNew && (
                <option value={NEW}>
                  {t('connector.proposal.newDeck', { name: wanted.name })}
                </option>
              )}
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="ka-btn ka-btn--primary"
              disabled={busy || mismatch || target === null || chosen.length === 0}
              onClick={() => void accept()}
            >
              {t('connector.proposal.accept', { count: chosen.length })}
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--secondary"
              disabled={busy}
              onClick={() => void reject()}
            >
              {t('connector.proposal.reject')}
            </button>
          </div>
        </div>
      )}
      <ul className="flex flex-col gap-3">
        {usable.map((note, i) => (
          <NoteCard
            key={note.id}
            note={note}
            works={payload.sources ?? []}
            number={i + 1}
            checked={!excluded.has(note.id)}
            {...(open ? { onToggle: (on: boolean) => toggle(note.id, on) } : {})}
          />
        ))}
      </ul>
    </>
  );
}

/** Text of one side; every gap of a cloze is shown filled in. */
function Markdown({
  source,
  cloze = false,
  className,
}: {
  source: string;
  cloze?: boolean;
  className: string;
}) {
  // renderMarkdown sanitizes its output, so text from Claude cannot bring markup or scripts along.
  const html = useMemo(
    () => renderMarkdown(source, cloze ? { cloze: { active: 'all', reveal: true } } : {}),
    [source, cloze],
  );
  return <div className={`markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

function NoteCard({
  note,
  works,
  number,
  checked,
  onToggle,
}: {
  note: ProposalNote;
  works: readonly ProposalSource[];
  number: number;
  checked: boolean;
  onToggle?: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const def = cardTypeRegistry.get(note.type);
  // All cards of a note show the same content, so the first one is enough to judge it.
  const { faces, count, hidden } = useMemo(() => {
    if (!def) return { faces: null, count: 0, hidden: [] };
    // Only usable notes get here (`isUsable`), so parsing cannot fail.
    const fields = parseFields(def, note.fields, note.typeVersion);
    const specs = generateCardsChecked(def, fields);
    const first = specs[0];
    if (!first) return { faces: null, count: 0, hidden: [] };
    const shown = def.faces(fields, first);
    return {
      faces: shown.cloze ? { ...shown, cloze: { active: 'all' as const }, back: '' } : shown,
      count: specs.length,
      // Nobody should accept something the preview keeps quiet about.
      hidden: def.hidden?.(fields) ?? [],
    };
  }, [def, note]);
  if (!def || !faces) return null;
  const label = t('connector.proposal.take', { number });
  return (
    <li className="ka-card flex items-start gap-3 p-4" data-testid="proposal-note">
      {onToggle && (
        <input
          type="checkbox"
          aria-label={label}
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
        />
      )}
      <div className={`flex min-w-0 flex-1 flex-col gap-2 ${checked ? '' : 'opacity-50'}`}>
        <p className="text-sm text-muted">
          {t(def.labelKey)}
          {count > 1 && ` · ${t('connector.proposal.cards', { count })}`}
          {note.tier === 'vertiefung' && ` · ${t('connector.proposal.extra')}`}
        </p>
        <Markdown
          className="font-medium"
          source={faces.front}
          {...(faces.cloze ? { cloze: true } : {})}
        />
        {faces.back.trim() !== '' && (
          <Markdown className="border-t border-line pt-2 text-secondary" source={faces.back} />
        )}
        {hidden.map((h) => (
          <p key={h.labelKey} className="text-sm">
            <span className="font-medium">{t(h.labelKey)}</span>
            {h.text !== undefined && ` ${h.text}`}
          </p>
        ))}
        {note.extra !== undefined && (
          <div className="text-sm">
            <p className="font-medium">{t('connector.proposal.background')}</p>
            <Markdown className="text-secondary" source={note.extra} />
          </div>
        )}
        <Citations note={note} works={works} />
        <TagList tags={note.tags} />
      </div>
    </li>
  );
}

/** What the note cites, with the address the citation will open once it is accepted. */
function Citations({ note, works }: { note: ProposalNote; works: readonly ProposalSource[] }) {
  const { t } = useTranslation();
  const cited = (note.sources ?? []).flatMap((ref) => {
    const work = works.find((w) => w.id === ref.sourceId);
    return work ? [{ ref, work, url: webUrl(work.url) }] : [];
  });
  if (cited.length === 0) return null;
  return (
    <div className="text-sm" data-testid="proposal-sources">
      <p className="font-medium">{t('connector.proposal.sources')}</p>
      <ul>
        {cited.map(({ ref, work, url }, i) => (
          <li key={i} className="text-secondary">
            {[
              work.title,
              work.edition,
              work.year,
              ref.section,
              ref.page && t('connector.proposal.page', { page: ref.page }),
            ]
              .filter(Boolean)
              .join(', ')}
            {url !== undefined && (
              <>
                {' '}
                <a href={url} target="_blank" rel="noopener noreferrer" className="ka-link">
                  {new URL(url).host}
                </a>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
