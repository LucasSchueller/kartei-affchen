import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { I18nextProvider } from 'react-i18next';
import { createMemoryHistory } from '@tanstack/react-router';
import { newId, type KarteiStore, type SyncState } from '@kartei/core';
import { openDexieStore, useIndexedDbGlobals } from '@kartei/storage-dexie';
import { SYNC_ACCOUNT_HEADER } from '@kartei/sync-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account/AccountProvider';
import type { FetchLike } from '../account/api';
import { navigationHooks } from '../account/navigation';
import { App } from '../App';
import { cardTypeRegistry } from '../card-types/registry';
import { initI18n } from '../i18n';
import { AppRouter, createAppRouter } from '../router';
import { StoreProvider } from '../store/StoreProvider';
import { captureConnectRequest, clearConnectRequest, hasConnectRequest } from './pending';

const mira = { id: 'u1', email: 'mira@example.test', name: 'Mira', isAdmin: false };
const server = {
  registrationMode: 'invite',
  mail: false,
  google: false,
  passkeys: false,
  connector: true,
};
const SEARCH = '?client_id=https%3A%2F%2Fclaude.ai%2Fmeta&state=42';
const PARAMS = { client_id: 'https://claude.ai/meta', state: '42' };
const DENIED = 'https://claude.ai/cb?error=access_denied&state=42';
const REQUEST = {
  client: { name: 'Claude', host: 'claude.ai' },
  scopes: ['cards:read', 'cards:propose'],
  deniedTo: DENIED,
};

type Handler = (body: unknown) => Response | Promise<Response>;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

let restore: () => void;
let store: KarteiStore;
let assign: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  const factory = new IDBFactory();
  restore = useIndexedDbGlobals(factory, IDBKeyRange);
  vi.stubGlobal('indexedDB', factory);
  store = await openDexieStore();
  localStorage.clear();
  assign = vi.spyOn(navigationHooks, 'assign').mockImplementation(() => undefined);
});
afterEach(() => {
  clearConnectRequest();
  store.close();
  restore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Call {
  key: string;
  body: unknown;
  account: string | null;
}

/** Stands in for the server; unknown routes behave like an unreachable network. */
function fakeServer(routes: Record<string, Handler>, signedIn = true) {
  const calls: Call[] = [];
  const all: Record<string, Handler> = {
    'GET /gesund': () => json(200, { accounts: true }),
    'GET /api/auth/me': () => json(200, { user: signedIn ? mira : null, server }),
    'GET /api/auth/methods': () =>
      json(200, { password: true, google: null, passkeys: [], lastSignInMethod: null }),
    'GET /api/connector/proposals': () => json(200, { proposals: [] }),
    ...routes,
  };
  const fetchFn: FetchLike = async (path, init) => {
    const key = `${init?.method ?? 'GET'} ${path}`;
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ key, body, account: new Headers(init?.headers).get(SYNC_ACCOUNT_HEADER) });
    const handler = all[key];
    if (!handler) throw new TypeError('network down');
    return handler(body);
  };
  const sent = (key: string) => calls.filter((c) => c.key === key);
  return { fetchFn, sent };
}

async function renderAt(path: string, fetchFn: FetchLike) {
  const i18n = await initI18n();
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <I18nextProvider i18n={i18n}>
      <App>
        <StoreProvider store={store}>
          <AccountProvider fetchFn={fetchFn}>
            <AppRouter router={router} />
          </AccountProvider>
        </StoreProvider>
      </App>
    </I18nextProvider>,
  );
  return router;
}

const allNotes = async () => store.notes.listByDecks((await store.decks.list()).map((d) => d.id));

const requested = () => {
  captureConnectRequest({ pathname: '/verbinden', search: SEARCH }, window.history);
};

describe('consent page', () => {
  it('shows who asks and connects with the chosen rights only', async () => {
    requested();
    const { fetchFn, sent } = fakeServer({
      'POST /api/connector/authorize/check': () => json(200, REQUEST),
      'POST /api/connector/authorize': () => json(200, { redirectTo: 'https://claude.ai/cb?c=1' }),
    });
    await renderAt('/verbinden', fetchFn);
    expect(await screen.findByText(/Claude \(claude\.ai\) möchte/)).toBeInTheDocument();
    expect(screen.getByText(/Anthropic übertragen/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Karten und Lernstand lesen/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Verbinden' }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?c=1');
    });
    expect(sent('POST /api/connector/authorize')[0]?.account).toBe(mira.id);
    expect(sent('POST /api/connector/authorize')[0]?.body).toEqual({
      params: PARAMS,
      scopes: ['cards:propose'],
    });
    expect(hasConnectRequest()).toBe(false);
  });

  it('cannot connect without any right and tells Claude about a refusal', async () => {
    requested();
    const { fetchFn, sent } = fakeServer({
      'POST /api/connector/authorize/check': () => json(200, REQUEST),
    });
    await renderAt('/verbinden', fetchFn);
    for (const box of await screen.findAllByRole('checkbox')) await userEvent.click(box);
    expect(screen.getByRole('button', { name: 'Verbinden' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Ablehnen' }));
    expect(assign).toHaveBeenCalledWith(DENIED);
    expect(sent('POST /api/connector/authorize')).toHaveLength(0);
    expect(hasConnectRequest()).toBe(false);
  });

  it('asks for the password again when the sign-in is not fresh', async () => {
    requested();
    let fresh = false;
    const { fetchFn } = fakeServer({
      'POST /api/connector/authorize/check': () => json(200, REQUEST),
      'POST /api/connector/authorize': () =>
        fresh
          ? json(200, { redirectTo: 'https://claude.ai/cb?c=2' })
          : json(403, { error: 'REAUTH_REQUIRED' }),
      'POST /api/auth/reauth': () => {
        fresh = true;
        return json(200, { user: mira });
      },
    });
    await renderAt('/verbinden', fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Verbinden' }));
    await userEvent.type(await screen.findByLabelText(/Passwort/), 'Geheim-1');
    await userEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?c=2');
    });
  });

  it('never leaves the app for a request the server does not accept', async () => {
    requested();
    const { fetchFn } = fakeServer({
      'POST /api/connector/authorize/check': () =>
        json(422, { error: 'invalid_client', redirectTo: null }),
    });
    await renderAt('/verbinden', fetchFn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Diese Anfrage ist ungültig');
    expect(screen.queryByRole('button', { name: 'Verbinden' })).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it('has nothing to confirm when opened by hand', async () => {
    const { fetchFn, sent } = fakeServer({});
    await renderAt('/verbinden', fetchFn);
    await waitFor(() => {
      expect(screen.getByText(/nichts zu bestätigen/)).toBeInTheDocument();
    });
    expect(sent('POST /api/connector/authorize/check')).toHaveLength(0);
  });

  it('comes back after signing in', async () => {
    requested();
    const { fetchFn } = fakeServer(
      {
        'POST /api/auth/sign-in': () => json(200, { user: mira }),
        'POST /api/connector/authorize/check': () => json(200, REQUEST),
      },
      false,
    );
    const router = await renderAt('/verbinden', fetchFn);
    const link = await screen.findAllByRole('link', { name: 'Anmelden' });
    await userEvent.click(link[link.length - 1]!);
    await userEvent.type(await screen.findByLabelText('E-Mail-Adresse'), mira.email);
    await userEvent.type(screen.getByLabelText('Passwort'), 'Geheim-1');
    await userEvent.click(screen.getByRole('button', { name: 'Anmelden' }));
    expect(await screen.findByText(/Claude \(claude\.ai\) möchte/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/verbinden');
  });
});

describe('Claude in the settings', () => {
  const connection = {
    id: 'c1',
    name: 'Claude',
    scopes: ['cards:read', 'cards:propose'],
    createdAt: '2026-12-01T10:00:00.000Z',
    lastUsedAt: null,
  };

  it('shows the address and ends a connection', async () => {
    let connections = [connection];
    const { fetchFn, sent } = fakeServer({
      'GET /api/connector/connections': () =>
        json(200, { url: 'https://karten.example.test/mcp', connections }),
      'DELETE /api/connector/connections/c1': () => {
        connections = [];
        return json(204);
      },
    });
    await renderAt('/einstellungen', fetchFn);
    await userEvent.click(await screen.findByRole('link', { name: /^Claude/ }));
    expect(await screen.findByLabelText('Adresse für den Konnektor')).toHaveValue(
      'https://karten.example.test/mcp',
    );
    expect(screen.getByText('Lesen, Karten vorschlagen')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Trennen' }));
    expect(await screen.findByText(/Claude hat keinen Zugriff mehr/)).toBeInTheDocument();
    expect(screen.queryByTestId('connections')).not.toBeInTheDocument();
    expect(sent('DELETE /api/connector/connections/c1')).toHaveLength(1);
  });

  it('keeps the connection in the list when ending it failed', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/connector/connections': () =>
        json(200, { url: 'https://karten.example.test/mcp', connections: [connection] }),
    });
    await renderAt('/einstellungen/claude', fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Trennen' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('connections')).toBeInTheDocument();
  });

  it('is not offered when the server has the connector switched off', async () => {
    const { fetchFn } = fakeServer({
      'GET /api/auth/me': () => json(200, { user: mira, server: { ...server, connector: false } }),
      'GET /api/connector/connections': () => json(404, { error: 'not_found' }),
    });
    await renderAt('/einstellungen', fetchFn);
    expect(await screen.findByText(mira.email)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Claude/ })).not.toBeInTheDocument();
  });
});

describe('proposals', () => {
  const ID = newId();
  const [deckId, basicId, clozeId] = [newId(), newId(), newId()];
  const summary = {
    id: ID,
    title: 'Knoten',
    status: 'open',
    noteCount: 2,
    acceptedCount: null,
    createdAt: '2026-12-27T10:00:00.000Z',
    decidedAt: null,
  };
  const note = (id: string, type: string, fields: object) => ({
    id,
    type,
    typeVersion: cardTypeRegistry.get(type)?.version,
    fields,
    tags: ['knoten'],
    tier: 'kern',
  });
  const payload = {
    version: 1,
    deck: { kind: 'new', id: deckId, name: 'Segeln', parentId: null },
    notes: [
      note(basicId, 'basic', {
        front: 'Wofür nimmt man den **Palstek**?',
        back: 'Feste Schlaufe<img src=x onerror="alert(1)">',
        reverse: false,
      }),
      note(clozeId, 'cloze', { text: 'Der {{c1::Achtknoten}} verhindert das Ausrauschen.' }),
    ],
  };
  const DETAIL = `GET /api/connector/proposals/${ID}`;
  const DECIDE = `POST /api/connector/proposals/${ID}/decision`;
  const routes = (more: Record<string, Handler> = {}): Record<string, Handler> => ({
    'GET /api/connector/proposals': () => json(200, { proposals: [summary] }),
    [DETAIL]: () => json(200, { ...summary, payload }),
    ...more,
  });

  it('leads from the home page to the cards and takes only the chosen ones', async () => {
    const { fetchFn, sent } = fakeServer(routes({ [DECIDE]: () => json(204) }));
    await renderAt('/decks', fetchFn);
    expect(await screen.findByTestId('proposals-hint')).toHaveTextContent('Knoten');
    await userEvent.click(screen.getByRole('link', { name: /Knoten/ }));

    expect(await screen.findByText('Palstek')).toBeInTheDocument();
    expect(screen.getByText('Achtknoten')).toBeInTheDocument();
    expect(document.querySelector('[onerror]')).toBeNull();
    // Nothing is in the store before the person agrees.
    expect(await allNotes()).toHaveLength(0);

    await userEvent.click(screen.getByRole('checkbox', { name: 'Notiz 2 übernehmen' }));
    await userEvent.click(screen.getByRole('button', { name: '1 Notiz übernehmen' }));
    expect(await screen.findByText('1 Notiz ist jetzt in deinem Stapel.')).toBeInTheDocument();

    const notes = await allNotes();
    expect(notes.map((n) => n.id)).toEqual([basicId]);
    expect((await store.decks.list()).map((d) => d.name)).toEqual(['Segeln']);
    expect(sent(DECIDE)).toEqual([
      { key: DECIDE, body: { status: 'accepted', acceptedCount: 1 }, account: mira.id },
    ]);
    expect(screen.queryByRole('button', { name: /übernehmen/ })).not.toBeInTheDocument();
  });

  it('keeps the cards when the server is away and adds nothing twice', async () => {
    let online = false;
    const { fetchFn } = fakeServer(
      routes({
        [DECIDE]: () => {
          if (!online) throw new TypeError('network down');
          return json(204);
        },
      }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: '2 Notizen übernehmen' }));
    expect(await screen.findByText(/auf diesem Gerät gespeichert/)).toBeInTheDocument();
    expect(await allNotes()).toHaveLength(2);
    online = true;
    await userEvent.click(screen.getByRole('button', { name: '2 Notizen übernehmen' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /übernehmen/ })).not.toBeInTheDocument();
    });
    expect(await allNotes()).toHaveLength(2);
    expect(await store.decks.list()).toHaveLength(1);
  });

  it('rejects without touching the cards', async () => {
    const { fetchFn, sent } = fakeServer(routes({ [DECIDE]: () => json(204) }));
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschlag ablehnen' }));
    expect(await screen.findByText('Diesen Vorschlag hast du abgelehnt.')).toBeInTheDocument();
    expect(sent(DECIDE)[0]?.body).toEqual({ status: 'rejected', acceptedCount: 0 });
    expect(await allNotes()).toHaveLength(0);
    expect(await store.decks.list()).toHaveLength(0);
  });

  it('shows the decision of another device instead of the own one', async () => {
    let decided = false;
    const { fetchFn } = fakeServer(
      routes({
        [DETAIL]: () => json(200, { ...summary, status: decided ? 'accepted' : 'open', payload }),
        [DECIDE]: () => {
          decided = true;
          return json(409, { error: 'already_decided' });
        },
      }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschlag ablehnen' }));
    expect(await screen.findByText('Diesen Vorschlag hast du angenommen.')).toBeInTheDocument();
  });

  it('reports a changed account instead of a decision', async () => {
    const { fetchFn } = fakeServer(
      routes({ [DECIDE]: () => json(409, { error: 'accountMismatch' }) }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: 'Vorschlag ablehnen' }));
    expect(await screen.findByText(/inzwischen ein anderes Konto/)).toBeInTheDocument();
    expect(screen.queryByText('Diesen Vorschlag hast du abgelehnt.')).not.toBeInTheDocument();
  });

  it('puts nothing into the data of another account', async () => {
    const { fetchFn, sent } = fakeServer(routes({ [DECIDE]: () => json(204) }));
    vi.spyOn(store.sync, 'getState').mockResolvedValue({ accountId: 'u2' } as SyncState);
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: '2 Notizen übernehmen' }));
    expect((await screen.findAllByText(/Daten eines anderen Kontos/)).length).toBeGreaterThan(0);
    expect(await store.decks.list()).toHaveLength(0);
    expect(sent(DECIDE)).toHaveLength(0);
  });

  it('accepts on a device whose data belongs to no account yet', async () => {
    const { fetchFn } = fakeServer(routes({ [DECIDE]: () => json(204) }));
    vi.spyOn(store.sync, 'getState').mockResolvedValue({ accountId: null } as SyncState);
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: '2 Notizen übernehmen' }));
    expect(await screen.findByText('2 Notizen sind jetzt in deinem Stapel.')).toBeInTheDocument();
  });

  it('clears the page when another account takes over', async () => {
    let user = mira;
    const { fetchFn } = fakeServer({
      ...routes(),
      'GET /api/auth/me': () => json(200, { user, server }),
      [DETAIL]: () =>
        user === mira ? json(200, { ...summary, payload }) : json(404, { error: 'not_found' }),
    });
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    expect(await screen.findByText('Palstek')).toBeInTheDocument();
    user = { ...mira, id: 'u2', email: 'anna@example.test', name: 'Anna' };
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByText('Diesen Vorschlag gibt es nicht mehr.')).toBeInTheDocument();
    expect(screen.queryByText('Palstek')).not.toBeInTheDocument();
  });

  it('can be accepted again after a card was deleted, without bringing it back', async () => {
    const { fetchFn } = fakeServer(routes());
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    await userEvent.click(await screen.findByRole('button', { name: '2 Notizen übernehmen' }));
    await screen.findByText(/auf diesem Gerät gespeichert/);
    await store.decks.softDelete(deckId);
    const other = await store.decks.create({ parentId: null, name: 'Segeln' });
    await userEvent.click(screen.getByRole('button', { name: '2 Notizen übernehmen' }));
    expect(await screen.findByText(/2 hattest du schon gelöscht/)).toBeInTheDocument();
    expect(await store.notes.listByDecks([other.id])).toHaveLength(0);
  });

  it('shows what the faces of a card leave out', async () => {
    const notes = [
      note(newId(), 'choice', {
        question: 'Was gehört zur Rettungsweste?',
        kind: 'single',
        negated: true,
        shuffle: true,
        options: [
          { id: 'o1', text: 'Fender', correct: true },
          { id: 'o2', text: 'Pfeife', correct: false },
        ],
      }),
      note(newId(), 'free-text', {
        prompt: 'Was ist Lee?',
        answer: 'Die dem Wind abgewandte Seite.',
        keywords: ['abgewandt', 'Seite'],
        extra: '',
      }),
    ];
    const { fetchFn } = fakeServer(
      routes({ [DETAIL]: () => json(200, { ...summary, payload: { ...payload, notes } }) }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    const shown = await screen.findAllByTestId('proposal-note');
    expect(shown[0]).toHaveTextContent('Gesucht ist, was nicht zutrifft.');
    expect(shown[1]).toHaveTextContent('Stichworte abgewandt, Seite');
  });

  it('shows background and sources with the address a citation will open', async () => {
    const work = {
      id: newId(),
      short: 'SEE',
      title: 'Seemannschaft',
      url: 'https://example.org/s',
    };
    const cited = {
      ...note(newId(), 'basic', { front: 'Was ist Lee?', back: 'Windabgewandt', reverse: false }),
      extra: 'Gegenteil ist Luv.',
      sources: [{ sourceId: work.id, page: '12' }],
    };
    const { fetchFn } = fakeServer(
      routes({
        [DETAIL]: () =>
          json(200, { ...summary, payload: { ...payload, notes: [cited], sources: [work] } }),
      }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    const shown = await screen.findByTestId('proposal-note');
    expect(shown).toHaveTextContent('Gegenteil ist Luv.');
    expect(shown).toHaveTextContent('Seemannschaft, S. 12');
    expect(screen.getByRole('link', { name: 'example.org' })).toHaveAttribute('href', work.url);
  });

  it('names cards it cannot read instead of losing them silently', async () => {
    const broken = { ...payload, notes: [payload.notes[0], note(newId(), 'basic', { front: 1 })] };
    const { fetchFn } = fakeServer(
      routes({ [DETAIL]: () => json(200, { ...summary, payload: broken }) }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    expect(await screen.findByText(/1 Notiz braucht eine neuere Version/)).toBeInTheDocument();
    expect(screen.getAllByTestId('proposal-note')).toHaveLength(1);
  });

  it('refuses contents it does not understand', async () => {
    const { fetchFn } = fakeServer(
      routes({ [DETAIL]: () => json(200, { ...summary, payload: { version: 9 } }) }),
    );
    await renderAt(`/vorschlaege/${ID}`, fetchFn);
    expect(await screen.findByRole('alert')).toHaveTextContent('neuere Version der App');
  });

  it('stays quiet on the home page without network', async () => {
    const { fetchFn, sent } = fakeServer({ 'GET /api/connector/proposals': () => json(500) });
    await renderAt('/decks', fetchFn);
    await waitFor(() => {
      expect(sent('GET /api/connector/proposals')).not.toHaveLength(0);
    });
    expect(screen.queryByTestId('proposals-hint')).not.toBeInTheDocument();
  });
});
