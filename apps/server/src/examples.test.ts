import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AuthService } from '@kartei/auth';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createApp } from './app.js';
import { exampleRoutes } from './examples.js';

let root: string;
let dir: string;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'examples-'));
  dir = path.join(root, 'beispiele');
  await mkdir(dir);
  await writeFile(path.join(root, 'geheim.lernpaket'), 'secret');
});
afterEach(() => rm(root, { recursive: true, force: true }));

function app(examplesDir: string | null, signedIn = true) {
  const me = (signedIn
    ? () => Promise.resolve({ user: { id: 'u1' }, sessionId: 's1', setCookie: [] })
    : () => Promise.resolve(null)) as unknown as AuthService['me'];
  return createApp({
    checkDatabase: () => Promise.resolve({ ok: true }),
    trustedProxies: [],
    mediaDir: root,
    version: 'test',
    webRoot: root,
    accounts: true,
    getRemoteAddress: () => '203.0.113.7',
    configure: (a) => a.route('/', exampleRoutes({ me }, examplesDir)),
  });
}

it('lists the packages of the folder and serves a swapped file without a restart', async () => {
  await writeFile(path.join(dir, 'Übung (Probe).lernpaket'), 'v1');
  await writeFile(path.join(dir, 'notizen.txt'), 'x');
  const server = app(dir);
  const list = await server.request('/api/examples');
  expect(await list.json()).toEqual({
    examples: [{ file: 'Übung (Probe).lernpaket', name: 'Übung (Probe)', size: 2 }],
  });
  const url = `/api/examples/${encodeURIComponent('Übung (Probe).lernpaket')}`;
  expect(await (await server.request(url)).text()).toBe('v1');
  await writeFile(path.join(dir, 'Übung (Probe).lernpaket'), 'v2');
  expect(await (await server.request(url)).text()).toBe('v2');
});

it('gives nothing to visitors who are not signed in', async () => {
  await writeFile(path.join(dir, 'a.lernpaket'), 'v1');
  const server = app(dir, false);
  expect((await server.request('/api/examples')).status).toBe(401);
  expect((await server.request('/api/examples/a.lernpaket')).status).toBe(401);
});

it('serves only packages of the folder', async () => {
  await writeFile(path.join(dir, 'notizen.txt'), 'x');
  const server = app(dir);
  for (const name of ['notizen.txt', '../geheim.lernpaket', 'fehlt.lernpaket']) {
    const res = await server.request(`/api/examples/${encodeURIComponent(name)}`);
    expect(res.status, name).toBe(404);
  }
});

it('offers nothing without a configured or existing folder', async () => {
  for (const d of [null, path.join(root, 'fehlt')]) {
    const res = await app(d).request('/api/examples');
    expect(await res.json()).toEqual({ examples: [] });
  }
});

it('says which package a file is and its version, also after a swap', async () => {
  const write = (packageVersion: string) =>
    writeFile(
      path.join(dir, 'a.lernpaket'),
      zipSync({
        'manifest.json': strToU8(
          JSON.stringify({
            format: 'lernpaket',
            version: 1,
            kind: 'share',
            createdBy: 'test',
            createdAt: '2030-01-01T00:00:00.000Z',
            packageVersion,
          }),
        ),
        'content.json': strToU8(
          JSON.stringify({ decks: [{ id: 'd', name: 'D' }], notes: [], padding: packageVersion }),
        ),
      }),
    );
  const server = app(dir);
  const list = async () =>
    ((await (await server.request('/api/examples')).json()) as { examples: unknown[] }).examples;
  await write('1.0.0');
  const [first] = (await list()) as { packageKey: string }[];
  expect(first).toMatchObject({
    version: '1.0.0',
    createdAt: '2030-01-01T00:00:00.000Z',
    rootDeckIds: [first?.packageKey],
  });
  await write('1.0.0-later');
  expect(await list()).toMatchObject([{ version: '1.0.0-later', packageKey: first?.packageKey }]);
});
