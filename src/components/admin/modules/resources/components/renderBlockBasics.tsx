/**
 * Headers, text, field grids, signatures, tables, checkboxes, radios.
 * One slice of the printed-form block renderers behind renderBlock.tsx. They
 * draw the form's grid (`formSheetParts.tsx`): a question in a shaded label
 * cell, its answer in a white cell beside it, several pairs to a row.
 */
import { cleanHtml } from '@/utils/safeHtml';
import { Fragment } from 'react';
import {
  SectionHeaderData,
  TextData,
  FieldGridData,
  FieldGridItem,
  TableData,
  SignatureData,
  CheckboxTableData,
  RadioOptionsData,
} from '../builder/types';
import { gridAnswerKey } from '@/shared/forms/answerKeys';
import { answerLines } from '@/shared/forms/longAnswer';
import type { ResolveFunction } from './renderBlockShared';
import {
  SheetGrid,
  TickBox,
  TickOptions,
  type RenderOptions,
  type SheetCell,
} from './formSheetParts';
import { answerFor, clampPairs, labelText, sectionNumber } from './formSheetValues';
import { sliceHtml, windowed, type RowWindow } from '../templates/formSplit';

export function renderSectionHeader(data: SectionHeaderData) {
  const number = sectionNumber(data.number);
  return (
    <div className="nwf-bar">
      {number && <span className="nwf-bar-num">{number}</span>}
      <h2>{data.title}</h2>
    </div>
  );
}

/** Text; with `part`, only those of its paragraphs, headings and list items. */
export function renderText(data: TextData, part?: RowWindow) {
  const html = cleanHtml(data.content || '');
  return (
    <div
      className="nwf-text"
      dangerouslySetInnerHTML={{
        __html: part ? cleanHtml(sliceHtml(html, part.from, part.to)) : html,
      }}
    />
  );
}

/** Height of one line of handwriting in an answer box, in millimetres. */
const WRITING_LINE_MM = 6;

/**
 * Questions in rows of label and answer pairs, `columns` pairs to a row. The
 * last question of a short row takes the rest of it. A long answer has its
 * label across the grid and its box under it, as tall as its lines. A question
 * without a key of its own prints the answer given under the key its block
 * gives it.
 */
export function renderFieldGrid(
  blockId: string,
  data: FieldGridData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  options?: RenderOptions,
) {
  const fields = data.fields ?? [];
  if (fields.length === 0) return null;
  const pairs = clampPairs(data.columns);
  const rows: SheetCell[][] = [];
  const answer = (field: FieldGridItem, index: number) =>
    answerFor(resolveNestedKey(formData, gridAnswerKey(blockId, field, index)), field.key, options);

  let run: Array<[FieldGridItem, number]> = [];
  const endRow = () => {
    if (run.length === 0) return;
    const rowFields = run;
    rows.push(
      rowFields.flatMap(([field, index], i) => {
        const isLast = i === rowFields.length - 1;
        return [
          { kind: 'label', content: labelText(field.label, field.required) },
          {
            kind: 'answer',
            span: isLast ? 1 + (pairs - rowFields.length) * 2 : undefined,
            content: answer(field, index),
          },
        ] satisfies SheetCell[];
      }),
    );
    run = [];
  };

  fields.forEach((field, index) => {
    const lines = answerLines(field);
    if (lines === 1) {
      run.push([field, index]);
      if (run.length === pairs) endRow();
      return;
    }
    endRow();
    rows.push(
      [{ kind: 'label', span: pairs * 2, content: labelText(field.label, field.required) }],
      [
        {
          kind: 'answer',
          span: pairs * 2,
          className: 'nwf-long',
          height: `${lines * WRITING_LINE_MM}mm`,
          content: answer(field, index),
        },
      ],
    );
  });
  endRow();
  return <SheetGrid pairs={pairs} rows={rows} part={options?.rows} />;
}

/**
 * One row a signatory: the signature in a tall cell, and the date beside it.
 * A name typed to sign is printed in the signature cell.
 */
export function renderSignature(data: SignatureData, signedAs: (index: number) => unknown) {
  const signatories = data.signatories ?? [];
  if (signatories.length === 0) return null;
  const rows = signatories.map((signatory, index): SheetCell[] => {
    const name = textOf(signedAs(index));
    const signature: SheetCell = {
      kind: 'answer',
      className: name ? 'nwf-tall nwf-signed' : 'nwf-tall',
      content: name || undefined,
    };
    return data.showDate
      ? [
          { kind: 'label', content: signatory.label },
          signature,
          { kind: 'label', content: 'Date' },
          { kind: 'answer' },
        ]
      : [
          { kind: 'label', content: signatory.label },
          { ...signature, span: 3 },
        ];
  });
  return <SheetGrid rows={rows} />;
}

/** An answer as text: a typed answer trimmed, anything else nothing. */
function textOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

/** Every cell is fixed text: nothing to fill in, so the columns can follow the words. */
const allFixedText = (data: TableData) =>
  (data.rows ?? []).length > 0 &&
  (data.rows ?? []).every((row) => (row.cells ?? []).every((cell) => cell.type === 'static'));

/** Each column's heading first, then its cells; the row headings make the first column. */
function columnTexts(data: TableData): string[][] {
  const width = Math.max(0, ...(data.rows ?? []).map((row) => (row.cells ?? []).length));
  const columns: string[][] = Array.from({ length: width }, (_, c) => [
    data.hasColumnHeaders ? (data.columnHeaders?.[c] ?? '') : '',
    ...(data.rows ?? []).map((row) => row.cells?.[c]?.value ?? ''),
  ]);
  if (!data.hasRowHeaders) return columns;
  return [['', ...(data.rows ?? []).map((_, r) => data.rowHeaders?.[r] ?? '')], ...columns];
}

/**
 * Each column's share of the width, in percent, from the longest words in it.
 * `columns` holds each column's heading and then its cells. A heading wraps
 * well enough, so it counts for less than a cell; no column is starved.
 */
export function staticColumnShares(columns: readonly string[][]): number[] {
  const weights = columns.map(([heading = '', ...cells]) =>
    Math.max(6, Math.min(heading.length, 24), ...cells.map((cell) => Math.min(cell.length, 40))),
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => Math.round((weight / total) * 1000) / 10);
}

/** A table of the author's own: headings shaded, cells white, `{{key}}` filled in. */
export function renderTable(
  data: TableData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  options?: RenderOptions,
) {
  const cellContent = (cell: TableData['rows'][number]['cells'][number]) => {
    if (cell.type === 'field') {
      return answerFor(resolveNestedKey(formData, cell.value), cell.value, options);
    }
    return (cell.value ?? '').replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key: string) => {
      const resolved = resolveNestedKey(formData, key);
      return typeof resolved === 'string' || typeof resolved === 'number'
        ? String(resolved)
        : match;
    });
  };

  const shares = allFixedText(data) ? staticColumnShares(columnTexts(data)) : null;

  return (
    <table className="nwf-grid">
      {shares && (
        <colgroup>
          {shares.map((share, i) => (
            <col key={i} style={{ width: `${share}%` }} />
          ))}
        </colgroup>
      )}
      {data.hasColumnHeaders && (
        <thead>
          <tr>
            {data.hasRowHeaders && <th aria-hidden="true" />}
            {(data.columnHeaders ?? []).map((header, i) => (
              <th key={i} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {windowed(data.rows ?? [], options?.rows).map(([row, rowIndex]) => (
          <tr key={row.id ?? rowIndex}>
            {data.hasRowHeaders && (
              <th scope="row">{data.rowHeaders?.[rowIndex] || `Row ${rowIndex + 1}`}</th>
            )}
            {(row.cells ?? []).map((cell, cellIndex) => (
              <td key={cellIndex}>{cellContent(cell)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Short answers ("Yes", "No") sit beside each question, two questions to a row. */
const isShortChoice = (columns: readonly string[]) =>
  columns.length > 0 && columns.length <= 3 && columns.every((c) => c.length <= 12);

/** The items' share of the row, in percent: what the tick columns leave, never under a third. */
export const tickItemShare = (columns: number) => Math.max(34, 100 - 14 * columns);

/** A list with one tick column and at least this many items prints two items to a row. */
const TWO_UP_FROM = 9;

/** The heading over the items, or an unheaded cell. */
function itemHeading(heading: string, width: string) {
  return heading ? (
    <th scope="col" style={{ width }}>
      {heading}
    </th>
  ) : (
    <th aria-hidden="true" style={{ width }} />
  );
}

/**
 * A long list with one tick column, two items to a row: the first half down
 * the left, the rest down the right, so the list still reads top to bottom.
 * Rows `part.from` to `part.to` of it hold the items from twice `from`,
 * and read top to bottom by themselves on the page they are on.
 */
function renderTwoUpList(
  heading: string,
  column: string,
  items: readonly string[],
  isTicked: (row: number, column: number) => boolean,
  part?: RowWindow,
) {
  const first = part ? part.from * 2 : 0;
  const last = part ? Math.min(part.to * 2, items.length) : items.length;
  const half = Math.ceil((last - first) / 2);
  const side = (key: string) => (
    <Fragment key={key}>
      {itemHeading(heading, '38%')}
      <th scope="col" className="nwf-centre" style={{ width: '12%' }}>
        {column}
      </th>
    </Fragment>
  );
  const item = (i: number) =>
    i < last ? (
      <Fragment key={i}>
        <th scope="row">
          <span className="nwf-item" data-item={i}>
            {items[i]}
          </span>
        </th>
        <td className="nwf-centre">
          <TickBox ticked={isTicked(i, 0)} />
        </td>
      </Fragment>
    ) : (
      <td key={i} colSpan={2} />
    );
  return (
    <table className="nwf-grid nwf-two-up">
      <thead>
        <tr>{[side('left'), side('right')]}</tr>
      </thead>
      <tbody>
        {Array.from({ length: half }, (_, r) => (
          <tr key={first + r}>{[item(first + r), item(first + r + half)]}</tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Options in columns, ticked where `isTicked` says the box was ticked; with
 * `part`, only those rows of it.
 */
export function renderCheckboxTable(
  data: CheckboxTableData,
  isTicked: (row: number, column: number) => boolean,
  part?: RowWindow,
) {
  const columns = data.columns ?? [];
  const items = data.rows ?? [];
  if (items.length === 0) return null;
  const heading = (data.itemHeader ?? '').trim();

  if (!heading && isShortChoice(columns)) {
    const rows: SheetCell[][] = [];
    for (let i = 0; i < items.length; i += 2) {
      const pair = items.slice(i, i + 2);
      rows.push(
        pair.flatMap((item, j) => [
          { kind: 'label' as const, content: item },
          {
            kind: 'answer' as const,
            span: pair.length === 1 && j === 0 ? 3 : undefined,
            content: <TickOptions options={columns} isTicked={(_, c) => isTicked(i + j, c)} />,
          },
        ]),
      );
    }
    return <SheetGrid rows={rows} part={part} />;
  }

  if (columns.length === 1 && items.length >= TWO_UP_FROM) {
    return renderTwoUpList(heading, columns[0], items, isTicked, part);
  }

  return (
    <table className="nwf-grid">
      <thead>
        <tr>
          {itemHeading(heading, `${tickItemShare(columns.length)}%`)}
          {columns.map((column, i) => (
            <th key={i} scope="col" className="nwf-centre">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {windowed(items, part).map(([item, i]) => (
          <tr key={i}>
            <th scope="row">{item}</th>
            {columns.map((_, j) => (
              <td key={j} className="nwf-centre">
                <TickBox ticked={isTicked(i, j)} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The question, and its options side by side in the answer cell; the one chosen is ticked. */
export function renderRadioOptions(data: RadioOptionsData, answer: unknown) {
  const chosen = typeof answer === 'string' ? answer : '';
  const options = (
    <TickOptions
      options={data.options ?? []}
      isTicked={(option) => chosen !== '' && option === chosen}
    />
  );
  return (
    <SheetGrid
      rows={[
        data.label
          ? [
              { kind: 'label', content: data.label },
              { kind: 'answer', span: 3, content: options },
            ]
          : [{ kind: 'answer', span: 4, content: options }],
      ]}
    />
  );
}
