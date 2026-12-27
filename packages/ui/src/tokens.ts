// Single source of truth for the design language "B · Wolkenleicht".
// Derived from the design canvas (tokens-b.json). CSS variables are generated from this file
// (see css.ts and theme.css); do not duplicate values anywhere else.

export type ThemeName = 'light' | 'dark';

export const colors = {
  light: {
    'bg.top': '#CDE8FF',
    'bg.mid': '#E9F5FF',
    'bg.bottom': '#F7FBFF',
    'bg.gradient': 'linear-gradient(180deg, #CDE8FF 0%, #E9F5FF 38%, #F7FBFF 100%)',
    'surface.glass': 'rgba(255,255,255,0.72)',
    'surface.glass.strong': 'rgba(255,255,255,0.85)',
    'surface.solid': '#FFFFFF',
    'border.glass': 'rgba(255,255,255,0.95)',
    border: '#CFE3F5',
    'border.subtle': '#E1EEF9',
    text: '#0F2A44',
    'text.secondary': '#3D5873',
    'text.muted': '#4A6580',
    'text.disabled': '#8AA0B5',
    primary: '#1665B8',
    'primary.hover': '#0F4C8C',
    'primary.soft': '#E6F2FC',
    'on.primary': '#FFFFFF',
    track: '#D6E8F7',
    'track.current': '#7FB5E6',
    'focus.ring': '#1665B8',
    'focus.halo': '#FFFFFF',
    danger: '#B3261E',
    'danger.soft': '#FDECEA',
    warning: '#8A5A00',
    'warning.soft': '#FFF4D6',
    success: '#1F6B43',
    'success.soft': '#E6F5EC',
    banana: '#F2C14E',
    'banana.dark': '#8A5A1C',
    'banana.soft': '#FFF1C9',
    'banana.ink': '#6B4A00',
    'mark.gelb': '#FFF0A8',
    'mark.orange': '#FFDDB8',
    'mark.rot': '#FFC9C4',
    'mark.rosa': '#FBD0E4',
    'mark.lila': '#E4D5FB',
    'mark.blau': '#C9E2FC',
    'mark.gruen': '#CDEFD3',
    'pair.1': '#1665B8',
    'pair.2': '#A84F12',
    'pair.3': '#7A3FA8',
    'pair.4': '#0F6F6A',
    'pair.5': '#A52C68',
    'pair.6': '#66610A',
    cloud: '#FFFFFF',
    'monkey.fur': '#D88A4B',
    'monkey.fur.dark': '#A9572A',
    'monkey.cream': '#F7DDBA',
    'monkey.pad': '#C4733A',
    'monkey.pad.dark': '#8F4A22',
    'monkey.eye': '#3A2218',
    'monkey.freckle': '#C47A45',
    'monkey.tongue': '#E07A6E',
    'monkey.shadow': '#D9E8F6',
  },
  dark: {
    'bg.top': '#0B1626',
    'bg.mid': '#0E1A2B',
    'bg.bottom': '#13233A',
    'bg.gradient': 'linear-gradient(180deg, #0B1626 0%, #0E1A2B 40%, #13233A 100%)',
    'surface.glass': 'rgba(26,43,66,0.72)',
    'surface.glass.strong': 'rgba(30,50,78,0.86)',
    'surface.solid': '#1A2B42',
    'border.glass': 'rgba(170,200,235,0.16)',
    border: '#2E4562',
    'border.subtle': '#24384F',
    text: '#E6EEF7',
    'text.secondary': '#B9C9DA',
    'text.muted': '#9DB2C8',
    'text.disabled': '#6B8299',
    primary: '#7CB8F2',
    'primary.hover': '#A3CEF6',
    'primary.soft': '#1E3A5C',
    'on.primary': '#0B1A2C',
    track: '#2A3F5A',
    'track.current': '#4F86BD',
    'focus.ring': '#A3CEF6',
    'focus.halo': '#0E1A2B',
    danger: '#FFB4AB',
    'danger.soft': '#3A1E22',
    warning: '#F5C76A',
    'warning.soft': '#3A2F18',
    success: '#7FD6A6',
    'success.soft': '#173226',
    banana: '#F5CC66',
    'banana.dark': '#A9742B',
    'banana.soft': '#3D3118',
    'banana.ink': '#F7D98B',
    'mark.gelb': '#5C4A0C',
    'mark.orange': '#6B3D12',
    'mark.rot': '#7A2226',
    'mark.rosa': '#732C52',
    'mark.lila': '#4F3A85',
    'mark.blau': '#1F4F86',
    'mark.gruen': '#1C5436',
    'pair.1': '#7CB8F2',
    'pair.2': '#F0A56B',
    'pair.3': '#C9A2F0',
    'pair.4': '#6FD0C8',
    'pair.5': '#F09AC4',
    'pair.6': '#D6CF6A',
    cloud: '#DCE7F3',
    'monkey.fur': '#D88A4B',
    'monkey.fur.dark': '#A9572A',
    'monkey.cream': '#F7DDBA',
    'monkey.pad': '#C4733A',
    'monkey.pad.dark': '#8F4A22',
    'monkey.eye': '#3A2218',
    'monkey.freckle': '#C47A45',
    'monkey.tongue': '#E07A6E',
    'monkey.shadow': '#B3C6DA',
  },
} as const;

export type ColorToken = keyof typeof colors.light;

export const cloudOpacity = { light: 1, dark: 0.92 } as const;

export const font = {
  family: "'Lexend', system-ui, sans-serif",
  weights: {
    light: 300,
    regular: 400,
    medium: 500,
    semibold: 600,
  },
  scale: {
    display: {
      size: 48,
      lineHeight: 1.0,
      weight: 600,
      use: 'große Zahl, z. B. fällige Karten',
    },
    'title.l': {
      size: 32,
      lineHeight: 1.1,
      weight: 600,
      use: 'Seitentitel',
    },
    'card.l': {
      size: 38,
      lineHeight: 1.15,
      weight: 600,
      use: 'Kartenvorderseite (kurz)',
    },
    'title.m': {
      size: 24,
      lineHeight: 1.2,
      weight: 600,
      use: 'Dialogtitel, Abschnitt',
    },
    'title.s': {
      size: 18,
      lineHeight: 1.3,
      weight: 500,
      use: 'Listenkopf',
    },
    'body.l': {
      size: 17,
      lineHeight: 1.45,
      weight: 500,
      use: 'Knöpfe, wichtige Zeilen',
    },
    body: {
      size: 16,
      lineHeight: 1.5,
      weight: 400,
      use: 'Fließtext, Kartenrückseite',
    },
    'body.s': {
      size: 14,
      lineHeight: 1.4,
      weight: 400,
      use: 'Nebentext',
    },
    caption: {
      size: 13,
      lineHeight: 1.35,
      weight: 400,
      use: 'Zähler, Intervalle',
    },
    'label.xs': {
      size: 11,
      lineHeight: 1.2,
      weight: 500,
      use: 'Tab-Leiste, nur mit Icon',
    },
  },
  minSize: 11,
  letterSpacing: 0,
} as const;

/** Reading settings for card content (concept 4.10): factor on the font size, line height. */
export const reading = {
  textSize: { small: 0.875, normal: 1, large: 1.15, xlarge: 1.3 },
  lineSpacing: { normal: 1.5, wide: 1.75, xwide: 2 },
} as const;

export const space = {
  '0': 0,
  '1': 4,
  '2': 8,
  '3': 12,
  '4': 16,
  '5': 20,
  '6': 24,
  '8': 32,
  '10': 40,
  '12': 48,
  '16': 64,
} as const;
export const size = {
  'touch.min': 44,
  'button.m': 44,
  'button.l': 52,
  rating: 58,
  tabbar: 70,
  row: 62,
} as const;
export const radius = {
  s: 12,
  m: 18,
  l: 28,
  xl: 32,
  pill: 999,
} as const;
export const shadow = {
  light: {
    '1': '0 6px 16px rgba(22,101,184,0.10)',
    '2': '0 10px 30px rgba(22,101,184,0.12)',
    '3': '0 18px 44px rgba(22,101,184,0.16)',
    primary: '0 8px 20px rgba(22,101,184,0.30)',
  },
  dark: {
    '1': '0 6px 16px rgba(0,0,0,0.30)',
    '2': '0 10px 30px rgba(0,0,0,0.36)',
    '3': '0 18px 44px rgba(0,0,0,0.44)',
    primary: '0 8px 20px rgba(124,184,242,0.22)',
  },
} as const;
export const glass = {
  blur: {
    card: 16,
    bar: 18,
  },
  saturate: 1.2,
  fallback:
    'Ohne backdrop-filter oder bei „Transparenz reduzieren“: surface.glass.strong ohne Blur.',
  light: {
    fill: 'rgba(255,255,255,0.72)',
    border: '1px solid rgba(255,255,255,0.95)',
  },
  dark: {
    fill: 'rgba(26,43,66,0.72)',
    border: '1px solid rgba(170,200,235,0.16)',
  },
} as const;
export const motion = {
  duration: {
    instant: 80,
    fast: 140,
    base: 220,
    slow: 320,
    flip: 360,
    travel: 560,
  },
  easing: {
    standard: 'cubic-bezier(0.2, 0, 0, 1)',
    enter: 'cubic-bezier(0, 0, 0, 1)',
    exit: 'cubic-bezier(0.3, 0, 1, 1)',
    float: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  },
  reduced:
    'Bei prefers-reduced-motion: keine Bewegung über Strecke, kein Federn, kein Kartenwenden. Nur Überblenden mit 120 ms, Äffchen statisch.',
} as const;
export const focus = {
  width: 2,
  offset: 2,
  style: 'outline 2px focus.ring, dazu 4px Halo in focus.halo',
} as const;

export const tokens = {
  colors,
  cloudOpacity,
  font,
  reading,
  space,
  size,
  radius,
  shadow,
  glass,
  motion,
  focus,
} as const;
