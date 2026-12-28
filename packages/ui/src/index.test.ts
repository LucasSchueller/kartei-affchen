import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AEFFCHEN_MOODS,
  Aeffchen,
  areas,
  applyThemePreference,
  colors,
  contrast,
  deckColorStyle,
  deckStyleVars,
  HUES,
  hueOf,
  iconHue,
  packageName,
  parseHex,
  Progress,
  ratingTones,
  readThemePreference,
  THEME_STORAGE_KEY,
  themeCss,
  varName,
  writeThemePreference,
} from './index.js';

// Reference values from the design canvas (tokens-b.json, deckColor.suggestions).
const SUGGESTIONS = [
  ['#6A5BD6', '#E7E5F8', '#6156C7', '#2D3766', '#A29DE5'],
  ['#E08A5C', '#FAECE5', '#825F51', '#4A4248', '#E2A383'],
  ['#F2C14E', '#FDF5E3', '#756E48', '#4E4F45', '#F2C14E'],
  ['#3FB58C', '#E0F3ED', '#29766C', '#234C54', '#71C6AC'],
  ['#4A9FE8', '#E2F0FB', '#3270A6', '#26476A', '#81BBED'],
  ['#E5677A', '#FBE7EA', '#9A5267', '#4B394F', '#E596A6'],
  ['#2A8C9A', '#DDEDEF', '#226F80', '#1E4257', '#75B3BF'],
  ['#8DAA5B', '#EDF1E5', '#547051', '#364948', '#A3BB82'],
  ['#B07CD8', '#F2EAF9', '#785FA4', '#3E3E66', '#C3A4E3'],
  ['#6B7C93', '#E7EAEE', '#54687F', '#2D3E55', '#9CAABB'],
] as const;

/** The canvas rounds one channel differently in one case; allow one step per channel. */
function maxChannelDiff(a: string, b: string): number {
  const [pa, pb] = [parseHex(a), parseHex(b)];
  return Math.max(...pa.map((v, i) => Math.abs(v - (pb[i] ?? 0))));
}

describe('@kartei/ui', () => {
  it('exposes its package name', () => {
    expect(packageName).toBe('@kartei/ui');
  });
});

describe('deck colour rule', () => {
  it.each(SUGGESTIONS)('%s matches the canvas values in both themes', (hex, lt, li, dt, di) => {
    const light = deckColorStyle(hex, 'light');
    const dark = deckColorStyle(hex, 'dark');
    for (const [actual, expected] of [
      [light.tint, lt],
      [light.ink, li],
      [dark.tint, dt],
      [dark.ink, di],
    ] as const) {
      expect(maxChannelDiff(actual, expected)).toBeLessThanOrEqual(1);
    }
  });

  it.each([...SUGGESTIONS.map((s) => s[0]), '#000000', '#FFFFFF', '#FF0000', '#00FF00', '#808080'])(
    'ink on tint reaches 4.5:1 for %s',
    (hex) => {
      for (const theme of ['light', 'dark'] as const) {
        const style = deckColorStyle(hex, theme);
        expect(contrast(parseHex(style.ink), parseHex(style.tint))).toBeGreaterThanOrEqual(4.5);
        expect(style.ratio).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it('adds a border only where the full colour is below 3:1 to the surface', () => {
    expect(deckColorStyle('#F2C14E', 'light').needsBorder).toBe(true);
    expect(deckColorStyle('#6A5BD6', 'light').needsBorder).toBe(false);
    expect(deckColorStyle('#F2C14E', 'dark').needsBorder).toBe(false);
    expect(deckColorStyle('#1A2B42', 'dark').needsBorder).toBe(true);
  });

  it('picks text on the full colour only if it reaches 4.5:1', () => {
    expect(deckColorStyle('#000000', 'light').onFull).toBe('#FFFFFF');
    expect(deckColorStyle('#FFFFFF', 'light').onFull).toBe('#0F2A44');
    expect(deckColorStyle('#808080', 'light').onFull).toBeNull();
  });

  it('accepts short hex and rejects invalid input', () => {
    expect(deckColorStyle('#fff', 'light').color).toBe('#FFFFFF');
    expect(() => deckColorStyle('red', 'light')).toThrow();
  });

  it('encodes both themes in light-dark() variables', () => {
    const vars = deckStyleVars('#F2C14E');
    expect(vars['--ka-deck-tint']).toBe('light-dark(#FDF5E3, #4E4F45)');
    expect(vars['--ka-deck-edge']).toBe('light-dark(#756E49, transparent)');
  });
});

describe('tokens', () => {
  it('keeps the contrast pairs the canvas promises', () => {
    const pairs: [string, string, 'light' | 'dark', number][] = [
      ['text', 'bg.bottom', 'light', 14.08],
      ['on.primary', 'primary', 'light', 5.85],
      ['danger', 'danger.soft', 'light', 5.72],
      ['text', 'bg.mid', 'dark', 14.93],
      ['on.primary', 'primary', 'dark', 8.34],
    ];
    for (const [fg, bg, theme, expected] of pairs) {
      const c = colors[theme] as Record<string, string>;
      const ratio = contrast(parseHex(c[fg] as string), parseHex(c[bg] as string));
      expect(ratio).toBeCloseTo(expected, 1);
    }
  });

  it('has the same token names in light and dark', () => {
    expect(Object.keys(colors.dark)).toEqual(Object.keys(colors.light));
  });

  it('keeps the committed theme.css in sync with the tokens', () => {
    const file = readFileSync(new URL('./theme.css', import.meta.url), 'utf8');
    expect(file).toBe(themeCss());
  });

  it('generates variables for both themes and the forced overrides', () => {
    const css = themeCss();
    expect(css).toContain(`${varName('primary')}: #1665B8;`);
    expect(css).toContain(`${varName('primary')}: #7CB8F2;`);
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain(":root[data-theme='dark']");
  });
});

describe('theme preference', () => {
  function memory(initial?: string) {
    const data = new Map<string, string>();
    if (initial !== undefined) data.set(THEME_STORAGE_KEY, initial);
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  }

  it('falls back to system for missing, invalid and blocked storage', () => {
    expect(readThemePreference(memory())).toBe('system');
    expect(readThemePreference(memory('purple'))).toBe('system');
    expect(readThemePreference(undefined)).toBe('system');
    const blocked = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readThemePreference(blocked)).toBe('system');
    expect(writeThemePreference(blocked, 'dark')).toBe(false);
  });

  it('round-trips a stored choice', () => {
    const storage = memory();
    expect(writeThemePreference(storage, 'dark')).toBe(true);
    expect(readThemePreference(storage)).toBe('dark');
  });

  it('sets and removes data-theme', () => {
    const attrs = new Map<string, string>();
    const root = {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      removeAttribute: (k: string) => void attrs.delete(k),
    };
    applyThemePreference(root, 'dark');
    expect(attrs.get('data-theme')).toBe('dark');
    applyThemePreference(root, 'system');
    expect(attrs.has('data-theme')).toBe(false);
  });
});

describe('components', () => {
  it('renders every mood as a labelled image or as decorative', () => {
    expect(AEFFCHEN_MOODS).toHaveLength(6);
    for (const mood of AEFFCHEN_MOODS) {
      const labelled = renderToStaticMarkup(createElement(Aeffchen, { mood, label: 'Äffchen' }));
      expect(labelled).toContain('role="img"');
      expect(labelled).toContain('aria-label="Äffchen"');
      const decorative = renderToStaticMarkup(createElement(Aeffchen, { mood }));
      expect(decorative).toContain('aria-hidden="true"');
      expect(decorative).not.toContain('role=');
      expect(decorative).not.toContain('<animate');
    }
  });

  it('maps rating counts to colour roles', () => {
    expect(ratingTones(2)).toEqual(['again', 'good']);
    expect(ratingTones(4)).toEqual(['again', 'hard', 'good', 'easy']);
    expect(ratingTones(5)).toEqual(['again', 'hard', 'neutral', 'good', 'easy']);
  });

  it('shows segments up to 20 cards and a bar above', () => {
    const segments = renderToStaticMarkup(
      createElement(Progress, { label: 'x', done: 4, total: 12 }),
    );
    expect(segments.match(/ka-progress__seg/g)).toHaveLength(12);
    expect(segments).toContain('aria-valuenow="4"');
    const bar = renderToStaticMarkup(createElement(Progress, { label: 'x', done: 23, total: 46 }));
    expect(bar).toContain('width:50%');
  });
});

describe('highlight colours', () => {
  const marks = Object.keys(colors.light).filter((k) => k.startsWith('mark.'));
  it.each(['light', 'dark'] as const)('keep text readable in the %s theme', (theme) => {
    const c = colors[theme] as Record<string, string>;
    expect(marks).toHaveLength(7);
    for (const m of marks) {
      // Hidden clozes (primary) and citations (muted) stand on them, too.
      expect(contrast(parseHex(c.text ?? ''), parseHex(c[m] ?? '')), m).toBeGreaterThanOrEqual(7);
      expect(contrast(parseHex(c.primary ?? ''), parseHex(c[m] ?? '')), m).toBeGreaterThanOrEqual(
        3,
      );
    }
  });
});

describe('hues and areas', () => {
  const ratio = (a: string | undefined, b: string | undefined) =>
    contrast(parseHex(a ?? ''), parseHex(b ?? ''));

  it.each(['light', 'dark'] as const)('hues are readable in the %s theme', (theme) => {
    const c = colors[theme] as Record<string, string>;
    for (const hue of HUES) {
      const ink = c[`hue.${hue}`];
      expect(ratio(ink, c[`hue.${hue}.soft`]), hue).toBeGreaterThanOrEqual(4.5);
      expect(ratio(ink, c['surface.solid']), hue).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(
    Object.entries(areas).flatMap(([name, area]) =>
      (['light', 'dark'] as const).map((theme) => [name, theme, area[theme]] as const),
    ),
  )('%s is readable in the %s theme', (_name, theme, area) => {
    const c = { ...colors[theme], ...area } as Record<string, string>;
    expect(ratio(c['on.primary'], c.primary)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c['on.primary'], c['primary.hover'])).toBeGreaterThanOrEqual(4.5);
    for (const under of ['surface.solid', 'primary.soft', 'bg.top', 'bg.bottom'])
      expect(ratio(c.primary, c[under]), under).toBeGreaterThanOrEqual(4.5);
    for (const bg of ['bg.top', 'bg.mid', 'bg.bottom', 'track'])
      for (const text of ['text', 'text.secondary', 'text.muted'])
        expect(ratio(c[text], c[bg]), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    for (const text of ['danger', 'warning', 'success'])
      expect(ratio(c[text], c['bg.top']), text).toBeGreaterThanOrEqual(4.5);
  });

  it('replaces the same known tokens in every area and theme', () => {
    const keys = Object.keys(areas.planning.light);
    for (const area of Object.values(areas))
      for (const theme of ['light', 'dark'] as const)
        expect(Object.keys(area[theme])).toEqual(keys);
    for (const key of keys) expect(Object.keys(colors.light)).toContain(key);
  });

  it('gives an icon and an id always the same hue', () => {
    expect(iconHue('calendar')).toBe('violet');
    expect(iconHue('stacks')).toBe('blue');
    const ids = Array.from({ length: 200 }, (_, i) => `deck-${i}`);
    expect(ids.map(hueOf)).toEqual(ids.map(hueOf));
    expect(new Set(ids.map(hueOf)).size).toBe(HUES.length);
  });
});

describe('line colours of matched pairs', () => {
  it.each(['light', 'dark'] as const)('stand out from the surface in the %s theme', (theme) => {
    const c = colors[theme] as Record<string, string>;
    const pairs = Object.keys(c).filter((k) => k.startsWith('pair.'));
    expect(pairs).toHaveLength(6);
    for (const p of pairs)
      expect(
        contrast(parseHex(c[p] ?? ''), parseHex(c['surface.solid'] ?? '')),
        p,
      ).toBeGreaterThanOrEqual(4.5);
  });
});
