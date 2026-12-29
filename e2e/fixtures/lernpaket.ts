import { crc32 } from 'node:zlib';

/** Minimal ZIP writer (stored entries) so e2e needs no extra dependency. */
function zip(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name, 'utf8');
    const data = typeof text === 'string' ? Buffer.from(text, 'utf8') : text;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    parts.push(local, nameBytes, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/**
 * A small hand-written share package (kind `share`, no progress): one deck, one basic note with
 * an `externalId`. Notes carry `updatedAt`: without it "keep local changes" (the default) never
 * takes a newer file. All contents are made up for the tests.
 */
export function sharePackage(opts: {
  front: string;
  back: string;
  updatedAt: string;
  deckName?: string;
}): Buffer {
  const manifest = {
    format: 'lernpaket',
    version: 1,
    kind: 'share',
    includesProgress: false,
    createdBy: 'e2e',
    counts: { decks: 1, notes: 1, cards: 0, logs: 0, media: 0 },
  };
  const content = {
    decks: [{ id: 'd-pruefung', name: opts.deckName ?? 'Paketstapel' }],
    notes: [
      {
        id: 'n-eins',
        externalId: 'pipeline:frage-1',
        deckId: 'd-pruefung',
        type: 'basic',
        fields: { front: opts.front, back: opts.back },
        createdAt: '2030-01-01T00:00:00.000Z',
        updatedAt: opts.updatedAt,
      },
    ],
  };
  return zip({
    'manifest.json': JSON.stringify(manifest),
    'content.json': JSON.stringify(content),
  });
}

/**
 * A share as an agent writes it: two image occlusion notes that name the same picture by path,
 * without a media list or cards in the file. All contents are made up for the tests.
 */
export function pathImagePackage(png: Buffer): Buffer {
  const masks = [
    { id: 'm1', shape: 'rect', x: 0.1, y: 0.1, w: 0.2, h: 0.1, answer: 'Wurzel' },
    { id: 'm2', shape: 'rect', x: 0.1, y: 0.5, w: 0.2, h: 0.1, answer: 'Stiel' },
  ];
  const note = (id: string, mode: string) => ({
    id,
    deckId: 'd-bild',
    type: 'image-occlusion',
    fields: { image: 'media/pflanze.png', mode, masks },
  });
  return zip({
    'manifest.json': JSON.stringify({
      format: 'lernpaket',
      version: 1,
      kind: 'share',
      createdBy: 'e2e',
    }),
    'content.json': JSON.stringify({
      decks: [{ id: 'd-bild', name: 'Bildstapel' }],
      notes: [note('n-erkunden', 'explore'), note('n-raten', 'guessOneShowRest')],
    }),
    'media/pflanze.png': png,
  });
}

/** A flow chart with places as in its original (ADR 0042). Made-up contents. */
export function flowPackage(): Buffer {
  const at = (x: number, y: number, w = 280, h = 60) => ({ x, y, w, h });
  const boxes = [
    { id: 'start', kind: 'terminal', text: '**Pflanze welkt**', given: true, at: at(260, 20) },
    {
      id: 'trocken',
      kind: 'decision',
      text: 'Erde trocken?',
      at: at(260, 150),
      next: [
        { to: 'giessen', label: 'ja' },
        { to: 'wurzeln', label: 'nein', via: [[660, 180]] },
      ],
    },
    { id: 'giessen', kind: 'action', text: 'Gießen', at: at(260, 280), next: [] },
    { id: 'wurzeln', kind: 'highlight', text: 'Umtopfen', at: at(580, 280, 160), next: [] },
    {
      id: 'info',
      kind: 'info',
      loose: true,
      given: true,
      text: 'Topf wiegen',
      at: at(20, 280, 210),
    },
  ];
  return zip({
    'manifest.json': JSON.stringify({
      format: 'lernpaket',
      version: 1,
      kind: 'share',
      createdBy: 'e2e',
    }),
    'content.json': JSON.stringify({
      decks: [{ id: 'd-ablauf', name: 'Ablaufstapel' }],
      notes: [
        {
          id: 'n-ablauf',
          deckId: 'd-ablauf',
          type: 'flow',
          fields: { prompt: 'Was tun?', original: { w: 800, h: 400 }, boxes },
        },
      ],
    }),
  });
}

/** One version of a package with several notes in two decks (ADR 0037). Made-up contents. */
export function versionedPackage(
  packageVersion: string,
  notes: { id: string; front: string; back: string; tags?: string[] }[],
): Buffer {
  return zip({
    'manifest.json': JSON.stringify({
      format: 'lernpaket',
      version: 1,
      kind: 'share',
      createdBy: 'e2e',
      packageId: 'e2e/pflanzen',
      packageVersion,
    }),
    'content.json': JSON.stringify({
      decks: [
        { id: 'd-pflanzen', name: 'Pflanzenkunde' },
        { id: 'd-blatt', name: 'Blätter', parentId: 'd-pflanzen' },
      ],
      notes: notes.map(({ id, front, back, tags = [] }) => ({
        id,
        deckId: 'd-blatt',
        type: 'basic',
        fields: { front, back },
        tags,
      })),
    }),
  });
}
