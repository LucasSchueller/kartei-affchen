import { renderMarkdown, type HighlightColor } from '@kartei/content';
import type { ExportLabels } from './types.js';

const MATH_RE = /\\\(([\s\S]{0,4000}?)\\\)|\\\[([\s\S]{0,4000}?)\\\]/g;
/** `[label](media:<id>)` without the `!` of an image: audio or video. */
const MEDIA_LINK_RE = /(?<!!)\[(?:[^\]\\]|\\.){0,300}\]\(media:([0-9a-f-]{36})\)/gi;
const IMAGE_RE = /!\[(?:[^\]\\]|\\.){0,300}\]\(media:([0-9a-f-]{36})\)/gi;

/**
 * Backgrounds of the highlights in Anki, which knows no classes of ours. Dark text goes with them,
 * so the text stays readable in Anki's night mode. The import maps each one back by its hue.
 */
const MARK_BACKGROUND: Record<HighlightColor, string> = {
  gelb: '#ffe98a',
  orange: '#ffcf9e',
  rot: '#ffb3ad',
  rosa: '#f9b8d8',
  lila: '#d8c2fa',
  blau: '#b3d6fb',
  gruen: '#b4e6bd',
};
const MARK_RE = /<mark class="ka-mark ka-mark-([a-z]+)">/g;

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Markdown of a field as Anki field HTML. `fileName` returns the package file name of a medium,
 * null if it cannot be packed. Cloze syntax stays literal, MathJax stays source.
 */
export function fieldHtml(
  markdown: string,
  fileName: (mediaId: string) => string | null,
  labels: Pick<ExportLabels, 'imageMissing' | 'audioMissing'>,
): string {
  if (markdown.trim() === '') return '';
  const kept: string[] = [];
  const keep = (html: string): string => `\uE200${kept.push(html) - 1}\uE201`;
  let source = markdown.replace(/[\uE200\uE201]/g, '').replace(MATH_RE, (m) => keep(escapeHtml(m)));
  source = source.replace(IMAGE_RE, (_m, id: string) => {
    const name = fileName(id.toLowerCase());
    return keep(name === null ? escapeHtml(`[${labels.imageMissing}]`) : `<img src="${name}">`);
  });
  source = source.replace(MEDIA_LINK_RE, (_m, id: string) => {
    const name = fileName(id.toLowerCase());
    return keep(name === null ? escapeHtml(`[${labels.audioMissing}]`) : `[sound:${name}]`);
  });
  return renderMarkdown(source)
    .trim()
    .replace(/^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>$/, '$1')
    .replace(
      MARK_RE,
      (_m, c: HighlightColor) =>
        `<span style="background-color: ${MARK_BACKGROUND[c]}; color: #000000">`,
    )
    .replace(/<\/mark>/g, '</span>')
    .replace(/\uE200(\d+)\uE201/g, (_m, i: string) => kept[Number(i)] ?? '');
}
