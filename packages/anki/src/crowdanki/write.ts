import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { v5 as uuidv5 } from 'uuid';
import type { Id } from '@kartei/core';
import { NOTETYPE_DEFS } from '../export/notetypes.js';
import type { ExportModel, NotetypeKey } from '../export/types.js';
import { ANKI_NAMESPACE } from '../mapping/ids.js';

/** Wrapper deck when an export has several top level decks (CrowdAnki has exactly one root). */
export const CROWDANKI_ROOT = 'Kartei-Äffchen';

const uuidFor = (what: string): Id => uuidv5(`crowdanki:${what}`, ANKI_NAMESPACE);

export interface WriteCrowdAnkiOptions {
  getMedia(id: Id): Promise<Uint8Array | null>;
  signal?: AbortSignal;
}

function noteModel(key: NotetypeKey): Record<string, unknown> {
  const t = NOTETYPE_DEFS[key];
  return {
    __type__: 'NoteModel',
    crowdanki_uuid: uuidFor(`model:${key}`),
    name: t.name,
    type: t.cloze ? 1 : 0,
    ...(t.stockKind !== undefined ? { originalStockKind: t.stockKind } : {}),
    css: t.css,
    flds: t.fields.map((f, ord) => ({
      name: f.name,
      ...(f.tag !== undefined ? { tag: f.tag } : {}),
      ord,
      font: 'Arial',
      media: [],
      rtl: false,
      size: 20,
      sticky: false,
    })),
    tmpls: t.templates.map((tpl, ord) => ({ ...tpl, ord, bafmt: '', bqfmt: '', did: null })),
    req: t.templates.map((_, ord) => [ord, 'any', [t.cloze ? 0 : ord]]),
    latexPre: '\\documentclass[12pt]{article}\n\\pagestyle{empty}\n\\begin{document}\n',
    latexPost: '\\end{document}',
    sortf: 0,
    tags: [],
    vers: [],
  };
}

/** `deck.json` of the model. CrowdAnki knows no learning progress and one deck per note. */
export function crowdAnkiDeck(model: ExportModel): {
  name: string;
  json: Record<string, unknown>;
} {
  const tops = model.decks.filter((d) => !d.includes('::'));
  const single = tops.length === 1;
  const rootName = single ? (tops[0] as string) : CROWDANKI_ROOT;
  const configId = uuidFor('config');
  const build = (full: string | null, name: string): Record<string, unknown> => {
    const prefix = full === null ? '' : `${full}::`;
    const children = model.decks.filter(
      (d) => d.startsWith(prefix) && !d.slice(prefix.length).includes('::'),
    );
    return {
      __type__: 'Deck',
      children: children.map((c) => build(c, c.slice(prefix.length))),
      crowdanki_uuid: uuidFor(`deck:${full ?? name}`),
      deck_config_uuid: configId,
      desc: '',
      dyn: 0,
      extendNew: 0,
      extendRev: 0,
      name,
      notes: model.notes
        // The first card decides the deck of a note.
        .filter((n) => n.deck === full)
        .map((n) => ({
          __type__: 'Note',
          data: '',
          fields: n.fields,
          flags: 0,
          guid: n.guid,
          note_model_uuid: uuidFor(`model:${n.notetype}`),
          tags: n.tags,
        })),
    };
  };
  const json = {
    ...build(single ? rootName : null, rootName),
    deck_configurations: [
      { __type__: 'DeckConfig', crowdanki_uuid: configId, name: 'Default', dyn: false },
    ],
    media_files: [...model.media.keys()],
    note_models: [...new Set(model.notes.map((n) => n.notetype))].map(noteModel),
  };
  return { name: rootName, json };
}

/** A folder `<deck>/deck.json` plus `<deck>/media/`, zipped; returns the zip as chunks. */
export async function writeCrowdAnki(
  model: ExportModel,
  o: WriteCrowdAnkiOptions,
): Promise<Uint8Array[]> {
  const { name, json } = crowdAnkiDeck(model);
  const folder = name.replace(/[\\/:*?"<>|.\x00-\x1f]/g, '_');
  const chunks: Uint8Array[] = [];
  let failure: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failure = err;
    else chunks.push(chunk);
  });
  const present: string[] = [];
  for (const [file, id] of model.media) {
    const data = await o.getMedia(id);
    o.signal?.throwIfAborted();
    if (!data) continue;
    const entry = new ZipPassThrough(`${folder}/media/${file}`);
    zip.add(entry);
    entry.push(data, true);
    present.push(file);
  }
  const deck = new ZipDeflate(`${folder}/deck.json`, { level: 6 });
  zip.add(deck);
  deck.push(
    new TextEncoder().encode(JSON.stringify({ ...json, media_files: present }, null, 2)),
    true,
  );
  zip.end();
  if (failure) throw failure as Error;
  return chunks;
}
