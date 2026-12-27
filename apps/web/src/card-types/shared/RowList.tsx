import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FieldIssue } from '@kartei/card-types';
import { Icon } from '@kartei/ui';
import { Issues } from './Issues';

export interface RowListProps<R> {
  rows: readonly R[];
  onRows: (rows: R[]) => void;
  /** A new row with a fresh id (ids are never reused). */
  create: () => R;
  /** Translations `legend`, `add`, `moveUp`, `moveDown`, `remove` below this key. */
  i18nBase: string;
  issues: readonly FieldIssue[];
  /** Path of the list in the fields; list-level issues show below the rows. */
  path: string;
  /** Test id of a row. */
  rowTestId?: string;
  /** In front of a row: a number, a letter or the tick of the right answer. */
  lead?: (row: R, index: number, patch: (change: Partial<R>) => void) => ReactNode;
  /** More options of a row, next to its buttons. */
  rowOptions?: (row: R, index: number) => ReactNode;
  /** Texts of one row; `open` while the row is worked on. */
  children: (
    row: R,
    index: number,
    patch: (change: Partial<R>) => void,
    open: boolean,
  ) => ReactNode;
}

/**
 * Rows of a card as they look while studying. The buttons to order and remove a row appear only
 * for the one that is worked on.
 */
export function RowList<R extends { id: string }>({
  rows,
  onRows,
  create,
  i18nBase,
  issues,
  path,
  rowTestId = 'editor-row',
  lead,
  rowOptions,
  children,
}: RowListProps<R>) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string | null>(null);
  // A row opens after the click, not while the button is pressed: the one that closes above it
  // would pull the clicked place away, and the click would get lost.
  const pressed = useRef(false);
  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by] as R, next[index] as R];
    onRows(next);
  }
  return (
    <fieldset className="flex min-w-0 flex-col gap-5">
      <legend className="sr-only">{t(`${i18nBase}.legend`)}</legend>
      {rows.map((row, index) => {
        const patch = (change: Partial<R>) =>
          onRows(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));
        const isOpen = open === row.id;
        return (
          <div
            key={row.id}
            data-testid={rowTestId}
            onPointerDownCapture={() => {
              pressed.current = true;
            }}
            onPointerCancel={() => {
              pressed.current = false;
            }}
            onClick={() => {
              pressed.current = false;
              setOpen(row.id);
            }}
            onKeyDownCapture={() => {
              pressed.current = false;
            }}
            onFocusCapture={() => {
              if (!pressed.current) setOpen(row.id);
            }}
            className="flex gap-4"
          >
            {lead?.(row, index, patch)}
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {children(row, index, patch, isOpen)}
              {/* Reachable by Tab even while closed; the focus then opens the row. */}
              <div className={isOpen ? 'flex flex-wrap items-center gap-1' : 'sr-only'}>
                {rowOptions?.(row, index)}
                <span className="ml-auto flex">
                  <button
                    type="button"
                    className="ka-row-tool"
                    aria-label={t(`${i18nBase}.moveUp`, { n: index + 1 })}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <Icon name="up" size={20} />
                  </button>
                  <button
                    type="button"
                    className="ka-row-tool"
                    aria-label={t(`${i18nBase}.moveDown`, { n: index + 1 })}
                    disabled={index === rows.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <Icon name="down" size={20} />
                  </button>
                  <button
                    type="button"
                    className="ka-row-tool"
                    aria-label={t(`${i18nBase}.remove`, { n: index + 1 })}
                    onClick={() => onRows(rows.filter((_, i) => i !== index))}
                  >
                    <Icon name="trash" size={20} />
                  </button>
                </span>
              </div>
            </div>
          </div>
        );
      })}
      <Issues issues={issues} path={path} />
      <button
        type="button"
        className="ka-add-row"
        onClick={() => {
          const row = create();
          setOpen(row.id);
          onRows([...rows, row]);
        }}
      >
        <Icon name="plus" size={20} />
        {t(`${i18nBase}.add`)}
      </button>
    </fieldset>
  );
}
