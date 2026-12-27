// Builds `data/` from the pinned npm packages and the word lists in `synonyms/`.
// Run: pnpm --filter @kartei/icons generate (after `build`, needs network and `tar`).
// Only needed after changing a word list or a version. Names are stored in user data: never drop one.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORY_IDS, SHARD_COUNTS, fold, shardOf } from '../dist/index.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = {
  hi: '@iconify-json/healthicons@1.2.19',
  ph: '@iconify-json/ph@1.2.2',
  fe: '@iconify-json/fluent-emoji-flat@1.2.6',
  phTags: '@phosphor-icons/core@2.1.1',
  hiTags: 'healthicons@3.1.0',
  cldr: 'cldr-annotations-full@49.1.0',
};

const temp = mkdtempSync(path.join(tmpdir(), 'kartei-icons-'));
const dirs = {};
for (const [key, spec] of Object.entries(SOURCES)) {
  const at = spec.lastIndexOf('@');
  const name = spec.slice(0, at);
  const version = spec.slice(at + 1);
  const url = `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`;
  dirs[key] = path.join(temp, key);
  mkdirSync(dirs[key]);
  execFileSync('curl', ['-fsSL', '-o', path.join(temp, `${key}.tgz`), url]);
  execFileSync('tar', [
    'xzf',
    path.join(temp, `${key}.tgz`),
    '-C',
    dirs[key],
    '--strip-components=1',
  ]);
}
const json = (key, file) => JSON.parse(readFileSync(path.join(dirs[key], file), 'utf8'));
const lines = (file) =>
  readFileSync(path.join(root, 'synonyms', file), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
const list = (text) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

// Dictionary: English name part -> German terms (first one is the label).
const words = new Map();
for (const file of [
  'woerter-medizin.txt',
  'woerter-alltag.txt',
  'woerter-objekte.txt',
  'woerter-zusaetze.txt',
]) {
  for (const line of lines(file)) {
    const split = line.indexOf(' = ');
    for (const key of list(line.slice(0, split))) {
      const terms = list(line.slice(split + 3));
      words.set(key, [...new Set([...(words.get(key) ?? []), ...terms])]);
    }
  }
}
const labels = new Map(
  lines('namen.txt').map((line) => {
    const split = line.indexOf(' = ');
    return [line.slice(0, split), line.slice(split + 3)];
  }),
);
const topics = lines('themen.txt').map((line) => {
  const split = line.lastIndexOf(' : ');
  return { terms: list(line.slice(0, split)), names: line.slice(split + 3).split(/\s+/) };
});

const NOISE = /^(\d+[a-z]*|alt\d*|x\d+|simple|fill|bold|\d+x\d+)$/;
/** Splits a name into the longest parts the dictionary knows. */
function segments(name) {
  const tokens = name.split('-');
  const parts = [];
  for (let i = 0; i < tokens.length;) {
    let end = tokens.length;
    while (end > i + 1 && !words.has(tokens.slice(i, end).join('-'))) end--;
    const key = tokens.slice(i, end).join('-');
    parts.push({ key, known: words.has(key) });
    i = end;
  }
  const useful = parts.filter((part) => part.known || !NOISE.test(part.key));
  return useful.length > 0 ? useful : parts;
}
const hasPart = (name, part) => `-${name}-`.includes(`-${part}-`);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const unknown = new Map();
function describe(name, tags, own) {
  const parts = segments(name);
  const whole = parts.length === 1;
  const level = [new Set(), new Set(), new Set(), new Set()];
  level[0].add(name.replaceAll('-', ' '));
  const names = [];
  for (const part of parts) {
    const terms = words.get(part.key);
    if (!terms) {
      if (!own) unknown.set(part.key, (unknown.get(part.key) ?? 0) + 1);
      names.push(part.key);
      level[1].add(part.key);
      continue;
    }
    names.push(terms[0]);
    level[own ? 2 : whole ? 0 : 1].add(terms[0]);
    terms.slice(1).forEach((term) => level[own || !whole ? 2 : 1].add(term));
  }
  if (own) {
    level[0].add(own.label);
    own.keywords.forEach((term) => level[1].add(term));
  }
  for (const tag of tags) {
    level[2].add(tag);
    const key = tag.toLowerCase().replace(/[\s_]+/g, '-');
    (words.get(key) ?? []).slice(0, 3).forEach((term) => level[3].add(term));
  }
  for (const topic of topics) {
    if (topic.names.some((part) => name === part || (part.length > 2 && hasPart(name, part)))) {
      topic.terms.forEach((term) => level[3].add(term));
    }
  }
  const exact = own ? undefined : labels.get(name);
  if (exact) level[0].add(exact);
  const label = own?.label ?? exact ?? names.map((n, i) => (i === 0 ? capital(n) : n)).join(', ');
  return { label, level };
}

const PH_CATEGORY = {
  HEALTH: 'medicine', PEOPLE: 'people', NATURE: 'nature', WEATHER: 'nature', MAP: 'travel',
  GAMES: 'activities', MEDIA: 'tech', DEVELOPMENT: 'tech', SYSTEM: 'tech', BRAND: 'tech',
  OBJECTS: 'objects', OFFICE: 'objects', COMMERCE: 'objects', FINANCE: 'objects',
  COMMUNICATION: 'symbols', ARROWS: 'symbols', DESIGN: 'symbols', EDITOR: 'symbols',
}; // prettier-ignore
const HI_CATEGORY = {
  body: 'body', people: 'people', emotions: 'emotions', places: 'travel', vehicles: 'travel',
  nutrition: 'food', exercise: 'activities', objects: 'objects', graphs: 'symbols',
  symbols: 'symbols', typography: 'symbols', shapes: 'symbols',
}; // prettier-ignore
const FE_CATEGORY = {
  'Smileys & Emotion': 'emotions', 'People & Body': 'people', 'Animals & Nature': 'nature',
  'Food & Drink': 'food', 'Travel & Places': 'travel', Activities: 'activities',
  Objects: 'objects', Symbols: 'symbols', Flags: 'symbols',
}; // prettier-ignore
// Name parts that put an icon into a further category, whatever its pack says.
const EXTRA = {
  learning:
    'book books notebook graduation-cap exam chalkboard chalkboard-teacher student pencil pen atom flask test-tube test-tubes microscope dna calculator translate globe abacus scroll ruler triangular-ruler straight-ruler compass-tool math-operations function sigma pi radical infinity backpack school certificate open-book scientist teacher alembic petri-dish telescope lightbulb light-bulb music-notes musical-note palette artist-palette gavel scales balance-scale justice training-class magnet classical-building memo puzzle-piece brain planet castle-turret',
  medicine:
    'ambulance syringe pill stethoscope dna microscope anatomical-heart lungs brain bone tooth drop-of-blood adhesive-bandage x-ray crutch microbe medical-symbol hospital thermometer face-with-medical-mask face-with-thermometer face-with-head-bandage health-worker test-tube helicopter police-car-light first-aid first-aid-kit wheelchair pregnant-woman heartbeat skull siren biohazard radioactive',
  body: 'anatomical-heart lungs brain bone tooth ear eye nose mouth tongue foot leg flexed-biceps hand skull',
  food: 'bread cheese egg carrot pepper avocado cherries orange pizza popcorn ice-cream cake cookie onigiri hamburger bowl-food bowl-steam cooking-pot chef-hat fork-knife coffee wine beer-bottle beer-stein martini champagne brandy tea-bag shrimp fish grains popsicle oven knife',
  nature:
    'animal cat dog horse bird rabbit cow butterfly paw-print tree leaf plant potted-plant flower forest',
  emotions: 'smiley',
};
const extras = Object.entries(EXTRA).map(([category, names]) => [category, names.split(' ')]);
function categories(name, base) {
  const all = new Set(base);
  for (const [category, parts] of extras) {
    if (parts.some((part) => hasPart(name, part))) all.add(category);
  }
  return [...all].map((id) => CATEGORY_IDS.indexOf(id)).sort((a, b) => a - b);
}

const termIds = new Map();
const termId = (text) => {
  const term = fold(text);
  if (term === '') return -1;
  if (!termIds.has(term)) termIds.set(term, termIds.size);
  return termIds.get(term);
};
const rows = [];
const shards = {};
function add(pack, set, key, name, tags, base, own) {
  const icon = set.icons[key];
  const { label, level } = describe(name, tags, own);
  const seen = new Set([-1]);
  const ids = level.map((terms) =>
    [...terms].map(termId).filter((id) => !seen.has(id) && seen.add(id)),
  );
  rows.push([pack, name, label, categories(name, base), ...ids]);
  const width = icon.width ?? set.width ?? 16;
  const height = icon.height ?? set.height ?? 16;
  // Ids inside a drawing must not clash with another icon on the same page.
  const body = icon.body.replace(/(\bid="|url\(#|href="#)/g, `$1${pack}-${name}-`);
  if (/<script|<foreignObject|\son\w+=|javascript:|href="(?!#)/i.test(body)) {
    throw new Error(`unsafe drawing: ${pack}:${name}`);
  }
  shards[pack] ??= Array.from({ length: SHARD_COUNTS[pack] }, () => ({}));
  shards[pack][shardOf({ pack, name })][name] = [width, height, body];
}

// Health Icons, outline style
{
  const set = json('hi', 'icons.json');
  const norm = (id) => id.replaceAll('_', '-').replace(/^(i|ui)-/, '');
  const meta = new Map(json('hiTags', 'public/icons/meta-data.json').map((m) => [norm(m.id), m]));
  for (const key of Object.keys(set.icons)) {
    if (!key.endsWith('-outline') || set.icons[key].hidden) continue;
    const name = key.slice(0, -'-outline'.length);
    const info = meta.get(norm(name)) ?? meta.get(norm(name).replace(/-alt\d*$/, ''));
    const tags = info ? [info.title, ...info.tags.filter((tag) => !tag.includes(':'))] : [];
    const base =
      HI_CATEGORY[info?.category] ?? (/^.$|^ui-|^i-/.test(name) ? 'symbols' : 'medicine');
    add('hi', set, key, name, tags, [base]);
  }
}
// Phosphor, duotone style
{
  const set = json('ph', 'icons.json');
  const { icons } = await import(pathToFileURL(path.join(dirs.phTags, 'dist/index.mjs')).href);
  const { IconCategory } = await import(
    pathToFileURL(path.join(dirs.phTags, 'dist/index.mjs')).href
  );
  const keyOf = new Map(Object.entries(IconCategory).map(([key, value]) => [value, key]));
  const meta = new Map(icons.map((icon) => [icon.name, icon]));
  for (const key of Object.keys(set.icons)) {
    if (!key.endsWith('-duotone') || set.icons[key].hidden) continue;
    const name = key.slice(0, -'-duotone'.length);
    const info = meta.get(name);
    const tags = (info?.tags ?? []).filter((tag) => !tag.startsWith('*'));
    const base = (info?.categories ?? []).map((c) => PH_CATEGORY[keyOf.get(c)]).filter(Boolean);
    add('ph', set, key, name, tags, base.length > 0 ? base : ['objects']);
  }
}
// Fluent Emoji, flat style, default skin tone. German names and keywords come from Unicode CLDR.
{
  const set = json('fe', 'icons.json');
  const of = {};
  for (const [category, names] of Object.entries(json('fe', 'metadata.json').categories)) {
    for (const name of names) of[name] = FE_CATEGORY[category];
  }
  const glyphs = new Map();
  for (const [code, name] of Object.entries(json('fe', 'chars.json'))) {
    if (!glyphs.has(name)) {
      glyphs.set(name, String.fromCodePoint(...code.split('-').map((hex) => parseInt(hex, 16))));
    }
  }
  const cldr = (lang) =>
    json('cldr', `annotations/${lang}/annotations.json`).annotations.annotations;
  const de = cldr('de');
  const en = cldr('en');
  const look = (table, glyph) =>
    table[glyph] ?? table[glyph.replaceAll('\ufe0f', '')] ?? table[`${glyph}\ufe0f`];
  for (const key of Object.keys(set.icons)) {
    if (/-(dark|light|medium)$/.test(key) || set.icons[key].hidden) continue;
    const glyph = glyphs.get(key) ?? '';
    const german = look(de, glyph);
    const english = look(en, glyph);
    const own = german && { label: german.tts?.[0] ?? key, keywords: [glyph, ...german.default] };
    add('fe', set, key, key, english?.default ?? [], [of[key] ?? 'symbols'], own);
  }
}

const out = path.join(root, 'data');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
writeFileSync(
  path.join(out, 'index.json'),
  JSON.stringify({ terms: [...termIds.keys()], icons: rows }),
);
for (const [pack, files] of Object.entries(shards)) {
  files.forEach((file, i) =>
    writeFileSync(path.join(out, `${pack}-${i}.json`), JSON.stringify(file)),
  );
}
rmSync(temp, { recursive: true, force: true });
const missing = [...unknown].sort((a, b) => b[1] - a[1]).map(([key, n]) => `${key}(${n})`);
console.log(`${rows.length} icons, ${termIds.size} terms`);
console.log(`without German word (${missing.length}): ${missing.join(' ')}`);
