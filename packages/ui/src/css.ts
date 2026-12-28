import {
  areas,
  cloudOpacity,
  colors,
  focus,
  font,
  glass,
  motion,
  radius,
  reading,
  shadow,
  size,
  space,
} from './tokens.js';
import type { ThemeName } from './tokens.js';

/** CSS custom property name for a token, e.g. `text.secondary` becomes `--ka-text-secondary`. */
export function varName(token: string): string {
  return `--ka-${token.replace(/\./g, '-')}`;
}

/** `var(--ka-...)` reference for a token. */
export function cssVar(token: string): string {
  return `var(${varName(token)})`;
}

type Declarations = Record<string, string | number>;

function render(selector: string, declarations: Declarations, indent = ''): string {
  const body = Object.entries(declarations)
    .map(([name, value]) => `${indent}  ${name}: ${value};`)
    .join('\n');
  return `${indent}${selector} {\n${body}\n${indent}}`;
}

function themeDeclarations(theme: ThemeName): Declarations {
  const out: Declarations = {};
  for (const [token, value] of Object.entries(colors[theme])) out[varName(token)] = value;
  out[varName('monkey.cloud.opacity')] = cloudOpacity[theme];
  for (const [key, value] of Object.entries(shadow[theme])) out[varName(`shadow.${key}`)] = value;
  out[varName('glass.fill')] = glass[theme].fill;
  out[varName('glass.border')] = glass[theme].border;
  out[varName('scrim')] = theme === 'light' ? 'rgba(15,42,68,0.32)' : 'rgba(0,0,0,0.56)';
  out['color-scheme'] = theme;
  return out;
}

/** What an area changes: its colours and the shadow of the main button. */
function areaRules(theme: ThemeName, root: string, indent = ''): string[] {
  return Object.entries(areas).map(([name, themes]) => {
    const out: Declarations = {};
    for (const [token, value] of Object.entries(themes[theme])) out[varName(token)] = value;
    const share = theme === 'light' ? '30%' : '22%';
    out[varName('shadow.primary')] =
      `0 8px 20px color-mix(in srgb, ${themes[theme].primary} ${share}, transparent)`;
    return render(`${root}[data-area='${name}']`, out, indent);
  });
}

function sharedDeclarations(): Declarations {
  const out: Declarations = {};
  out[varName('font.family')] = font.family;
  for (const [key, value] of Object.entries(space)) out[varName(`space.${key}`)] = `${value}px`;
  for (const [key, value] of Object.entries(size)) out[varName(`size.${key}`)] = `${value}px`;
  for (const [key, value] of Object.entries(radius)) out[varName(`radius.${key}`)] = `${value}px`;
  out[varName('glass.blur.card')] = `${glass.blur.card}px`;
  out[varName('glass.blur.bar')] = `${glass.blur.bar}px`;
  out[varName('glass.saturate')] = glass.saturate;
  for (const [key, value] of Object.entries(motion.duration))
    out[varName(`motion.duration.${key}`)] = `${value}ms`;
  for (const [key, value] of Object.entries(motion.easing))
    out[varName(`motion.ease.${key}`)] = value;
  out[varName('focus.width')] = `${focus.width}px`;
  out[varName('focus.offset')] = `${focus.offset}px`;
  out[varName('reading.scale')] = reading.textSize.normal;
  out[varName('reading.line-height')] = reading.lineSpacing.normal;
  return out;
}

/** One rule per non-default choice; `normal` is the value on `:root`, so no attribute is needed. */
function readingRules(): string[] {
  const rules = (attribute: string, variable: string, values: Record<string, number>) =>
    Object.entries(values)
      .filter(([key]) => key !== 'normal')
      .map(([key, value]) =>
        render(`:root[${attribute}='${key}']`, { [varName(variable)]: value }),
      );
  return [
    ...rules('data-text-size', 'reading.scale', reading.textSize),
    ...rules('data-line-spacing', 'reading.line-height', reading.lineSpacing),
  ];
}

/**
 * The generated theme stylesheet: light is the default, dark follows the system setting and can be
 * forced either way with `data-theme="light|dark"` on the root element.
 */
export function themeCss(): string {
  const dark = themeDeclarations('dark');
  return [
    '/* Generated from src/tokens.ts by `pnpm --filter @kartei/ui gen:css`. Do not edit. */',
    render(':root', { ...sharedDeclarations(), ...themeDeclarations('light') }),
    ...areaRules('light', ':root'),
    '@media (prefers-color-scheme: dark) {',
    render(":root:not([data-theme='light'])", dark, '  '),
    ...areaRules('dark', ":root:not([data-theme='light'])", '  '),
    '}',
    render(":root[data-theme='dark']", dark),
    ...areaRules('dark', ":root[data-theme='dark']"),
    ...readingRules(),
    '',
  ].join('\n');
}
