import { AUTOLINK_SKIP_SELECTOR } from '@kartei/content';
import { findMatches, normalizeText, resolveRef, type GlossaryMatcher } from '@kartei/glossary';
import type { Id } from '@kartei/core';
import type { GlossaryEntry } from '@kartei/core';
import type { MatchMode } from '@kartei/glossary';

/** Only rendered Markdown is linked; text React manages itself is never split. */
const SCOPE = '.markdown';
const AUTO_CLASS = 'ka-glossary--auto';

/** `data-glossary-entry` is set on every glossary span whose reference resolved. */
export const ENTRY_ATTR = 'data-glossary-entry';

function makeInteractive(span: HTMLElement, entryId: string): void {
  span.setAttribute(ENTRY_ATTR, entryId);
  span.setAttribute('role', 'button');
  span.setAttribute('tabindex', '0');
  span.setAttribute('aria-haspopup', 'dialog');
}

/** Replaces the auto-link spans of an earlier run by their text again (idempotent re-linking). */
function unwrapAuto(root: HTMLElement): void {
  const parents = new Set<Node>();
  for (const span of root.querySelectorAll(`.${AUTO_CLASS}`)) {
    const parent = span.parentNode;
    if (!parent) continue;
    parents.add(parent);
    span.replaceWith(document.createTextNode(span.textContent ?? ''));
  }
  for (const p of parents) p.normalize();
}

/** Makes `[[g:…]]` spans interactive; unresolvable ones stay plain text with a quiet mark. */
function markReferences(
  root: HTMLElement,
  entries: readonly GlossaryEntry[],
  order: readonly Id[],
): void {
  for (const span of root.querySelectorAll<HTMLElement>('span.ka-glossary[data-glossary-ref]')) {
    if (span.classList.contains(AUTO_CLASS)) continue;
    const entry = resolveRef(span.getAttribute('data-glossary-ref') ?? '', entries, order);
    if (entry) {
      makeInteractive(span, entry.id);
      span.classList.remove('ka-glossary--unresolved');
    } else {
      span.classList.add('ka-glossary--unresolved');
    }
  }
}

/** Front and back are counted separately: the nearest `section` is the face. */
function faceOf(node: Node, root: HTMLElement): Element {
  return node.parentElement?.closest('section') ?? root;
}

function textNodes(root: HTMLElement): Text[] {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const parent = n.parentElement;
      if (!parent || !parent.closest(SCOPE)) return NodeFilter.FILTER_REJECT;
      return parent.closest(AUTOLINK_SKIP_SELECTOR)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  return nodes;
}

function linkText(root: HTMLElement, matcher: GlossaryMatcher, mode: MatchMode): void {
  // Explicit references count as "seen" for the first-occurrence mode.
  const seen = new Map<Element, Set<string>>();
  const seenFor = (face: Element) => {
    let set = seen.get(face);
    if (!set) seen.set(face, (set = new Set()));
    return set;
  };
  for (const span of root.querySelectorAll<HTMLElement>(`.ka-glossary[${ENTRY_ATTR}]`)) {
    seenFor(faceOf(span, root)).add(span.getAttribute(ENTRY_ATTR) as string);
  }
  // Collect first, edit afterwards: the walker must not run on a changing tree.
  for (const node of textNodes(root)) {
    const text = normalizeText(node.data);
    const hits = findMatches(text, matcher, mode, seenFor(faceOf(node, root)));
    if (hits.length === 0) continue;
    const fragment = document.createDocumentFragment();
    let at = 0;
    for (const hit of hits) {
      if (hit.start > at) fragment.append(text.slice(at, hit.start));
      const span = document.createElement('span');
      span.className = `ka-glossary ${AUTO_CLASS}`;
      span.setAttribute('data-glossary-ref', hit.entryId);
      makeInteractive(span, hit.entryId);
      span.textContent = hit.text;
      fragment.append(span);
      at = hit.end;
    }
    if (at < text.length) fragment.append(text.slice(at));
    node.replaceWith(fragment);
  }
}

export interface LinkOptions {
  entries: readonly GlossaryEntry[];
  order: readonly Id[];
  matcher: GlossaryMatcher;
  mode: 'off' | MatchMode;
}

/**
 * Prepares the glossary spans inside `root`: explicit `[[g:…]]` references become interactive and,
 * unless `mode` is `off`, terms in the Markdown text are wrapped (ADR 0019 section 2). Stored
 * content is never touched. Safe to call again after the tree changed.
 */
export function applyGlossary(root: HTMLElement, o: LinkOptions): void {
  unwrapAuto(root);
  markReferences(root, o.entries, o.order);
  if (o.mode !== 'off') linkText(root, o.matcher, o.mode);
}
