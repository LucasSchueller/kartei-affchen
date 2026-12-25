import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Deck } from '@kartei/core';
import {
  CSV_TARGETS,
  csvRecords,
  guessMapping,
  looksLikeHeader,
  readCsv,
  type CsvLineError,
  type CsvMapping,
  type CsvRow,
  type CsvRowIssue,
} from '@kartei/csv';
import { logger } from '../errors/logger';
import { useStore } from '../store/StoreProvider';
import { importCsv, MAX_CSV_BYTES, type CsvImportResult } from './csvImport';
import { deckPathOptions } from './deckOptions';

type ErrorCode = 'tooLarge' | 'unreadable' | 'empty' | 'failed';

interface Table {
  name: string;
  rows: CsvRow[];
  errors: CsvLineError[];
  columns: number;
}

type Step =
  | { step: 'pick'; error?: ErrorCode }
  | { step: 'map'; table: Table }
  | { step: 'running' }
  | { step: 'report'; result: CsvImportResult; errors: CsvLineError[] };

const PREVIEW_ROWS = 5;
const MAX_LISTED = 20;
const NEW_DECK = '';

export interface CsvImportDialogProps {
  decks: readonly Deck[];
  onWritten?: () => void;
  onClose: () => void;
}

/** CSV import (Konzept 4.12): file, preview, column mapping, target deck, report. */
export function CsvImportDialog({ decks, onWritten, onClose }: CsvImportDialogProps) {
  const { t } = useTranslation();
  const store = useStore();
  const [state, setState] = useState<Step>({ step: 'pick' });
  const [header, setHeader] = useState(false);
  const [mapping, setMapping] = useState<CsvMapping>({});
  const [deckId, setDeckId] = useState<string>(NEW_DECK);
  const [deckName, setDeckName] = useState('');
  const options = useMemo(() => deckPathOptions(decks), [decks]);

  async function pick(file: File) {
    if (file.size > MAX_CSV_BYTES) {
      setState({ step: 'pick', error: 'tooLarge' });
      return;
    }
    try {
      const table = readCsv(new Uint8Array(await file.arrayBuffer()));
      if (table.rows.length === 0 && table.errors.length === 0) {
        setState({ step: 'pick', error: 'empty' });
        return;
      }
      const columns = Math.max(0, ...table.rows.map((r) => r.cells.length));
      const hasHeader = looksLikeHeader(table.rows[0]);
      setHeader(hasHeader);
      setMapping(guessMapping(hasHeader ? (table.rows[0]?.cells ?? null) : null, columns));
      setDeckName(file.name.replace(/\.[^.]*$/, ''));
      setState({
        step: 'map',
        table: { name: file.name, rows: table.rows, errors: table.errors, columns },
      });
    } catch (e) {
      logger.error('csv file could not be read', { err: e });
      setState({ step: 'pick', error: 'unreadable' });
    }
  }

  async function start(table: Table) {
    setState({ step: 'running' });
    try {
      const result = await importCsv(store, {
        rows: header ? table.rows.slice(1) : table.rows,
        mapping,
        target: deckId === NEW_DECK ? { newDeckName: deckName.trim() } : { deckId },
      });
      onWritten?.();
      setState({ step: 'report', result, errors: table.errors });
    } catch (e) {
      logger.error('csv import failed', { err: e });
      setState({ step: 'pick', error: 'failed' });
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-title"
      data-testid="csv-dialog"
      className="ka-dialog max-w-none"
    >
      <h2 id="csv-title" className="text-lg font-semibold">
        {t('csv.title')}
      </h2>

      {state.step === 'pick' && (
        <>
          <p className="text-sm text-muted">{t('csv.pickHint')}</p>
          {state.error && (
            <p role="alert" className="text-sm text-danger" data-testid="csv-error">
              {t(`csv.error.${state.error}`)}
            </p>
          )}
          <label className="flex flex-col gap-1">
            <span>{t('csv.pickFile')}</span>
            <input
              type="file"
              data-testid="csv-file"
              accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
              className="ka-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pick(file);
              }}
            />
          </label>
          <div className="flex justify-end">
            <button type="button" className="ka-btn ka-btn--secondary" onClick={onClose}>
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}

      {state.step === 'map' && (
        <MapStep
          table={state.table}
          header={header}
          onHeader={(value) => {
            setHeader(value);
            setMapping(
              guessMapping(
                value ? (state.table.rows[0]?.cells ?? null) : null,
                state.table.columns,
              ),
            );
          }}
          mapping={mapping}
          onMapping={setMapping}
          decks={options}
          deckId={deckId}
          onDeckId={setDeckId}
          deckName={deckName}
          onDeckName={setDeckName}
          onStart={() => void start(state.table)}
          onCancel={onClose}
        />
      )}

      {state.step === 'running' && <p role="status">{t('csv.running')}</p>}

      {state.step === 'report' && (
        <>
          <ul className="flex flex-col gap-1 text-sm" data-testid="csv-report">
            {(['created', 'updated', 'unchanged', 'skippedDeleted'] as const).map((key) => (
              <li key={key} className="flex justify-between gap-3">
                <span>{t(`csv.report.${key}`)}</span>
                <span className="tabular-nums" data-testid={`csv-report-${key}`}>
                  {state.result[key]}
                </span>
              </li>
            ))}
          </ul>
          <Issues issues={[...state.errors, ...state.result.issues]} />
          <div className="flex justify-end">
            <button
              type="button"
              data-testid="csv-done"
              className="ka-btn ka-btn--primary"
              onClick={onClose}
            >
              {t('csv.close')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Issues({ issues }: { issues: readonly (CsvLineError | CsvRowIssue)[] }) {
  const { t } = useTranslation();
  if (issues.length === 0) return null;
  const sorted = [...issues].sort((a, b) => a.line - b.line);
  return (
    <div className="flex flex-col gap-1 text-sm" data-testid="csv-issues">
      <p className="font-medium">{t('csv.issuesTitle', { count: sorted.length })}</p>
      <ul className="flex flex-col gap-1 text-secondary">
        {sorted.slice(0, MAX_LISTED).map((issue) => (
          <li key={`${issue.line}-${issue.code}`}>
            {t('csv.issueLine', { line: issue.line, text: t(`csv.issue.${issue.code}`) })}
          </li>
        ))}
        {sorted.length > MAX_LISTED && (
          <li>{t('csv.moreIssues', { count: sorted.length - MAX_LISTED })}</li>
        )}
      </ul>
    </div>
  );
}

function MapStep(props: {
  table: Table;
  header: boolean;
  onHeader: (v: boolean) => void;
  mapping: CsvMapping;
  onMapping: (m: CsvMapping) => void;
  decks: { id: string; label: string }[];
  deckId: string;
  onDeckId: (id: string) => void;
  deckName: string;
  onDeckName: (name: string) => void;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { table, header, mapping, deckId, deckName } = props;
  const body = header ? table.rows.slice(1) : table.rows;
  const columns = Array.from({ length: table.columns }, (_, i) => i);
  const columnLabel = (i: number): string => {
    const name = header ? table.rows[0]?.cells[i]?.trim() : '';
    return name ? name : t('csv.column', { number: i + 1 });
  };
  const { records, issues } = csvRecords(body, mapping, deckId);
  const ready =
    mapping.front !== undefined &&
    records.length > 0 &&
    (deckId !== NEW_DECK || deckName.trim() !== '');
  return (
    <>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          data-testid="csv-header"
          checked={header}
          onChange={(e) => props.onHeader(e.target.checked)}
        />
        <span>{t('csv.header')}</span>
      </label>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="csv-preview">
          <caption className="text-left text-muted">
            {t('csv.preview', { count: body.length })}
          </caption>
          <thead>
            <tr>
              {columns.map((i) => (
                <th key={i} scope="col" className="p-1 font-medium">
                  {columnLabel(i)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.slice(0, PREVIEW_ROWS).map((row) => (
              <tr key={row.line}>
                {columns.map((i) => (
                  <td key={i} className="max-w-48 truncate p-1">
                    {row.cells[i] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="font-medium">{t('csv.mapping')}</legend>
        {CSV_TARGETS.map((target) => (
          <label key={target} className="flex flex-col gap-1">
            <span>{t(`csv.target.${target}`)}</span>
            <select
              data-testid={`csv-map-${target}`}
              className="ka-input"
              value={mapping[target] ?? ''}
              onChange={(e) => {
                const next = { ...mapping };
                if (e.target.value === '') delete next[target];
                else next[target] = Number(e.target.value);
                props.onMapping(next);
              }}
            >
              <option value="">{t('csv.ignore')}</option>
              {columns.map((i) => (
                <option key={i} value={i}>
                  {columnLabel(i)}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p className="text-sm text-muted">{t('csv.idHint')}</p>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span>{t('csv.deck')}</span>
        <select
          data-testid="csv-deck"
          className="ka-input"
          value={deckId}
          onChange={(e) => props.onDeckId(e.target.value)}
        >
          <option value={NEW_DECK}>{t('csv.newDeck')}</option>
          {props.decks.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      {deckId === NEW_DECK && (
        <label className="flex flex-col gap-1">
          <span>{t('csv.deckName')}</span>
          <input
            data-testid="csv-deck-name"
            className="ka-input"
            value={deckName}
            onChange={(e) => props.onDeckName(e.target.value)}
          />
        </label>
      )}
      <Issues issues={[...table.errors, ...issues]} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="ka-btn ka-btn--secondary" onClick={props.onCancel}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          data-testid="csv-start"
          className="ka-btn ka-btn--primary"
          disabled={!ready}
          onClick={props.onStart}
        >
          {t('csv.start', { count: records.length })}
        </button>
      </div>
    </>
  );
}
