/**
 * Headers, text, field grids, signatures, tables, checkboxes, radios.
 * One slice of the printed-form block renderers behind renderBlock.tsx. They
 * draw the form's grid (`formSheetParts.tsx`): a question in a shaded label
 * cell, its answer in a white cell beside it, several pairs to a row.
 */
import DOMPurify from 'dompurify';
import {
  SectionHeaderData,
  TextData,
  FieldGridData,
  TableData,
  SignatureData,
  CheckboxTableData,
  RadioOptionsData,
} from '../builder/types';
import { gridAnswerKey } from '@/shared/forms/answerKeys';
import type { ResolveFunction } from './renderBlockShared';
import {
  SheetGrid,
  TickBox,
  TickOptions,
  type RenderOptions,
  type SheetCell,
} from './formSheetParts';
import { answerFor, clampPairs, labelText, sectionNumber } from './formSheetValues';

export function renderSectionHeader(data: SectionHeaderData) {
  const number = sectionNumber(data.number);
  return (
    <div className="nwf-bar">
      {number && <span className="nwf-bar-num">{number}</span>}
      <h2>{data.title}</h2>
    </div>
  );
}

export function renderText(data: TextData) {
  return (
    <div
      className="nwf-text"
      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(data.content || '') }}
    />
  );
}

/**
 * Questions in rows of label and answer pairs, `columns` pairs to a row. The
 * last question of a short row takes the rest of it. A question without a key
 * of its own prints the answer given under the key its block gives it.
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
  for (let start = 0; start < fields.length; start += pairs) {
    const rowFields = fields.slice(start, start + pairs);
    rows.push(
      rowFields.flatMap((field, i) => {
        const value = resolveNestedKey(formData, gridAnswerKey(blockId, field, start + i));
        const isLast = i === rowFields.length - 1;
        return [
          { kind: 'label', content: labelText(field.label, field.required) },
          {
            kind: 'answer',
            span: isLast ? 1 + (pairs - rowFields.length) * 2 : undefined,
            content: answerFor(value, field.key, options),
          },
        ] satisfies SheetCell[];
      }),
    );
  }
  return <SheetGrid pairs={pairs} rows={rows} />;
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

  return (
    <table className="nwf-grid">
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
        {(data.rows ?? []).map((row, rowIndex) => (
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

/** Options in columns, ticked where `isTicked` says the box was ticked. */
export function renderCheckboxTable(
  data: CheckboxTableData,
  isTicked: (row: number, column: number) => boolean,
) {
  const columns = data.columns ?? [];
  const items = data.rows ?? [];
  if (items.length === 0) return null;

  if (isShortChoice(columns)) {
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
    return <SheetGrid rows={rows} />;
  }

  return (
    <table className="nwf-grid">
      <thead>
        <tr>
          <th aria-hidden="true" style={{ width: '34%' }} />
          {columns.map((column, i) => (
            <th key={i} scope="col" className="nwf-centre">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((item, i) => (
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
