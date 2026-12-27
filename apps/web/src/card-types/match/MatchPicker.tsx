import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchAssignment, MatchFields, MatchPair } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { inOpenMenu, isTyping } from '../../a11y/keys';
import { Markdown } from '../free-text/shared';
import { Tappable } from '../shared/Tappable';
import type { ReviewProps } from '../types';
import { columnShare, curve, nextOpen, spokenText, withPair, without, type Point } from './board';
import './match.css';

const base = 'cardTypes.match';
/** Number of `pair.*` colours in the design tokens. */
const COLORS = 6;
/** Movement in px from which a press draws a line instead of tapping. */
const DRAG_FROM = 8;

type Side = 'left' | 'right';
interface End {
  side: Side;
  id: string;
}
interface Drag {
  from: End;
  to: Point;
  /** Item under the finger that would be joined. */
  over: string | undefined;
}

const keyOf = (end: End) => `${end.side}:${end.id}`;

function endAt(target: Element | null, box: Element | null): End | undefined {
  const item = target?.closest<HTMLElement>('[data-side]');
  if (!item || !box?.contains(item)) return undefined;
  return { side: item.dataset['side'] as Side, id: item.dataset['id']! };
}

export interface MatchPickerProps {
  fields: MatchFields;
  /** The answers in the order they are offered; must stay the same while assigning. */
  rights: readonly MatchPair[];
  assigned: MatchAssignment;
  onAssigned?: (assigned: MatchAssignment) => void;
  /** After checking: ids of the wrong terms. The board stays as it is and only takes colour. */
  wrong?: readonly string[];
  resolveMedia: ReviewProps<unknown>['resolveMedia'];
}

/**
 * Terms on the left, answers on the right, joined by lines. Nothing changes its place, neither
 * while assigning nor after checking. Shared by the study view and the mock exam, which never
 * passes `wrong`.
 */
export function MatchPicker({
  fields,
  rights,
  assigned,
  onAssigned,
  wrong,
  resolveMedia,
}: MatchPickerProps) {
  const { t } = useTranslation();
  const uid = useId();
  const done = wrong !== undefined;
  // Coming back to a question of the exam, some or all terms have their answer already.
  const [active, setActive] = useState(() => nextOpen(fields.pairs, assigned));
  const box = useRef<HTMLDivElement>(null);
  /** Terms in the order they were assigned, so Backspace can take back the last one. */
  const history = useRef(Object.keys(assigned));
  const ownerOf = (rightId: string) =>
    fields.pairs.find((pair) => assigned[pair.id] === rightId)?.id;

  function join(leftId: string, rightId: string) {
    const next = withPair(assigned, leftId, rightId);
    history.current = [
      ...history.current.filter((l) => l !== leftId && next[l] !== undefined),
      leftId,
    ];
    onAssigned?.(next);
    setActive(nextOpen(fields.pairs, next, leftId));
  }
  function release(leftId: string) {
    history.current = history.current.filter((l) => l !== leftId);
    if (assigned[leftId] !== undefined) onAssigned?.(without(assigned, leftId));
    setActive(leftId);
  }
  /** After mouse or finger no part keeps the focus, so Enter and Space check instead of tapping it. */
  function rest() {
    if (box.current?.contains(document.activeElement))
      (document.activeElement as HTMLElement).blur();
  }
  function tap(end: End, byKeyboard: boolean) {
    if (end.side === 'left') release(end.id);
    else if (active !== undefined) join(active, end.id);
    else {
      const owner = ownerOf(end.id);
      if (owner !== undefined) release(owner);
    }
    if (byKeyboard) moveFocus.current = true;
    else rest();
  }

  // With the keyboard the focus goes to the next free answer. Once all are joined it rests, so
  // Enter does the main action of the page.
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const free = box.current?.querySelector<HTMLElement>(
      '[data-side="right"][data-state="idle"] [role="button"]',
    );
    if (active !== undefined && free) free.focus();
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [active, assigned]);

  // Digits pick the answer with that number, Backspace takes back the last line.
  function onKey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.repeat || isTyping(e.target) || inOpenMenu(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // The question before handing in is no modal dialog, so the keys rest while it is open.
    if (document.querySelector('[role="alertdialog"]')) return;
    if (e.key === 'Backspace') {
      const last = history.current.at(-1);
      if (last === undefined) return;
      e.preventDefault();
      release(last);
      moveFocus.current = true;
    } else if (/^[1-9]$/.test(e.key) && active !== undefined) {
      const right = rights[Number(e.key) - 1];
      if (!right) return;
      e.preventDefault();
      tap({ side: 'right', id: right.id }, true);
    }
  }
  const latest = useRef(onKey);
  useLayoutEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    if (done) return;
    const listener = (e: KeyboardEvent) => latest.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [done]);

  /** Where the lines start and end: the plugs, relative to the board. */
  const [plugs, setPlugs] = useState<ReadonlyMap<string, Point>>(new Map());
  useLayoutEffect(() => {
    const board = box.current;
    if (!board) return;
    const measure = () => {
      const items = [...board.querySelectorAll<HTMLElement>('[data-side]')];
      // Offsets, not client rects: the card still moves in when it is measured first.
      setPlugs(
        new Map(
          items.map((el) => [
            `${el.dataset['side']}:${el.dataset['id']}`,
            {
              x: el.offsetLeft + (el.dataset['side'] === 'left' ? el.offsetWidth : 0),
              y: el.offsetTop + el.offsetHeight / 2,
            },
          ]),
        ),
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    // Pictures and fonts arrive late and change the height of the rows.
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    for (const item of board.querySelectorAll('[data-side]')) observer.observe(item);
    return () => observer.disconnect();
  }, [fields, rights]);

  // Drawing a line: a sideways pull starts it, an up or down pull still scrolls the page.
  const [drag, setDrag] = useState<Drag | undefined>(undefined);
  const press = useRef<{ id: number; from: End; x: number; y: number } | undefined>(undefined);
  const dragged = useRef(false);
  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    dragged.current = false;
    const from = endAt(e.target as Element, box.current);
    if (done || !from || !e.isPrimary || e.button !== 0) return;
    press.current = { id: e.pointerId, from, x: e.clientX, y: e.clientY };
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const start = press.current;
    const board = box.current;
    if (!start || !board || e.pointerId !== start.id) return;
    // Checked by a key while drawing, or released outside before the line had begun.
    if (done || e.buttons === 0) {
      onPointerCancel(e);
      return;
    }
    if (!dragged.current) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_FROM) return;
      dragged.current = true;
      board.setPointerCapture(e.pointerId);
    }
    const origin = board.getBoundingClientRect();
    const over = endAt(document.elementFromPoint(e.clientX, e.clientY), board);
    setDrag({
      from: start.from,
      to: { x: e.clientX - origin.left, y: e.clientY - origin.top },
      over: over && over.side !== start.from.side ? over.id : undefined,
    });
  }
  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerId !== press.current?.id) return;
    onPointerCancel(e);
    if (done || !drag) return;
    rest();
    if (drag.over === undefined) return;
    if (drag.from.side === 'left') join(drag.from.id, drag.over);
    else join(drag.over, drag.from.id);
  }
  function onPointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerId !== press.current?.id) return;
    press.current = undefined;
    setDrag(undefined);
  }

  const colorOf = (leftId: string): string =>
    `var(--ka-pair-${(fields.pairs.findIndex((p) => p.id === leftId) % COLORS) + 1})`;

  function item(end: End, pair: MatchPair, row: number) {
    const leftId = end.side === 'left' ? end.id : ownerOf(end.id);
    const rightId = leftId === undefined ? undefined : assigned[leftId];
    const joined = leftId !== undefined && rightId !== undefined;
    const isActive = !done && end.side === 'left' && active === end.id;
    const isRight = joined && !wrong?.includes(leftId);
    const state = done
      ? joined || end.side === 'left'
        ? isRight
          ? 'right'
          : 'wrong'
        : 'idle'
      : isActive
        ? 'open'
        : joined
          ? 'joined'
          : 'idle';
    const contentId = `${uid}-${end.side}-${end.id}`;
    const partner = !joined
      ? undefined
      : end.side === 'left'
        ? `${uid}-right-${rightId}`
        : `${uid}-left-${leftId}`;
    const isTarget = drag !== undefined && drag.from.side !== end.side && drag.over === end.id;
    const content = (
      <>
        {end.side === 'right' && row < 9 && (
          // Keeps its room after checking, so no text wraps differently.
          <kbd aria-hidden="true" className={`ka-key ${done ? 'invisible' : ''}`}>
            {row + 1}
          </kbd>
        )}
        <div id={contentId} className="min-w-0 flex-1">
          <Markdown
            source={end.side === 'left' ? pair.left : pair.right}
            resolveMedia={resolveMedia}
          />
        </div>
        {done && state !== 'idle' && (
          <span className="sr-only">{t(`${base}.${isRight ? 'right' : 'wrong'}`)}</span>
        )}
      </>
    );
    const partnerPair = fields.pairs.find((p) => p.id === (end.side === 'left' ? rightId : leftId));
    const partnerText =
      joined && partnerPair
        ? spokenText(end.side === 'left' ? partnerPair.right : partnerPair.left)
        : undefined;
    const describedBy = partner && `${uid}-joined ${partner}`;
    return (
      <li
        key={keyOf(end)}
        data-side={end.side}
        data-id={end.id}
        data-testid={`match-${end.side}`}
        data-state={state}
        data-target={isTarget || undefined}
        className="ka-match-item"
        style={{
          gridRow: row + 1,
          ...(joined && !done ? { '--ka-pair': colorOf(leftId) } : {}),
        }}
      >
        {done ? (
          <div className="ka-match-face">
            {content}
            {partnerText !== undefined && (
              <span className="sr-only">{`${t(`${base}.joinedWith`)} ${partnerText}`}</span>
            )}
          </div>
        ) : (
          <Tappable
            onTap={(byKeyboard) => tap(end, byKeyboard)}
            className="ka-match-face"
            aria-describedby={describedBy}
            {...(end.side === 'left' ? { 'aria-pressed': isActive } : {})}
            {...(end.side === 'right' && row < 9 ? { 'aria-keyshortcuts': String(row + 1) } : {})}
          >
            {content}
          </Tappable>
        )}
        <span aria-hidden="true" className="ka-match-plug">
          {done && end.side === 'left' && <Icon name={isRight ? 'check' : 'close'} size={16} />}
        </span>
      </li>
    );
  }

  const lines = fields.pairs.flatMap((pair) => {
    const rightId = assigned[pair.id];
    if (rightId === undefined) return [];
    const from = plugs.get(`left:${pair.id}`);
    const to = plugs.get(`right:${rightId}`);
    if (!from || !to) return [];
    const state = !done ? 'joined' : wrong.includes(pair.id) ? 'wrong' : 'right';
    return [{ key: `${pair.id}-${rightId}`, from, to, state, color: colorOf(pair.id) }];
  });
  const dragStart = drag && plugs.get(keyOf(drag.from));

  return (
    <div
      ref={box}
      className="ka-match-board"
      data-testid="match-board"
      data-dragging={drag !== undefined || undefined}
      data-done={done || undefined}
      data-answer-in-place={done || undefined}
      style={{ '--ka-match-share': columnShare(fields.pairs) } as CSSProperties}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDragStart={(e) => e.preventDefault()}
      onClickCapture={(e) => {
        // The click that ends a drawn line must not tap what lies below.
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <span id={`${uid}-joined`} hidden>
        {t(`${base}.joinedWith`)}
      </span>
      <ul role="list" aria-label={t(`${base}.left`)} className="contents">
        {fields.pairs.map((pair, i) => item({ side: 'left', id: pair.id }, pair, i))}
      </ul>
      <ul role="list" aria-label={t(`${base}.rightColumn`)} className="contents">
        {rights.map((pair, i) => item({ side: 'right', id: pair.id }, pair, i))}
      </ul>
      <svg aria-hidden="true" className="ka-match-lines">
        {lines.map((line) => (
          <path
            key={line.key}
            data-testid="match-line"
            data-state={line.state}
            d={curve(line.from, line.to)}
            pathLength={1}
            style={{ '--ka-pair': line.color } as CSSProperties}
          />
        ))}
        {drag && dragStart && !done && (
          <path
            data-state="drag"
            d={drag.from.side === 'left' ? curve(dragStart, drag.to) : curve(drag.to, dragStart)}
          />
        )}
      </svg>
    </div>
  );
}
