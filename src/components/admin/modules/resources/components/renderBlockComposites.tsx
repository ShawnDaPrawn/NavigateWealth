/**
 * Lists, numbered clauses and signatures kept together, drawn in the printed
 * form's grid (styles in `templates/formSheet.ts`). One slice of the form
 * block renderers behind renderBlock.tsx.
 */
import { cleanHtml } from '@/utils/safeHtml';
import { RepeaterData, SmartClauseData, NonBreakingSignatureData } from '../builder/types';
import type { ResolveFunction } from './renderBlockShared';
import { SheetGrid, type SheetCell } from './formSheetParts';
import { windowed, type RowWindow } from '../templates/formSplit';

/** Rows left blank under a list's headings when there is nothing to list yet, unless it says. */
const BLANK_ROWS = 3;
const MAX_BLANK_ROWS = 20;

/** The blank rows a list asks for, whole, from one to MAX_BLANK_ROWS; three when it does not say. */
export function blankRowsOf(data: { blankRows?: unknown }): number {
  const rows = Number(data.blankRows);
  if (data.blankRows === undefined || data.blankRows === null || !Number.isFinite(rows)) {
    return BLANK_ROWS;
  }
  return Math.min(MAX_BLANK_ROWS, Math.max(1, Math.floor(rows)));
}

/**
 * A list with a row per item (policies, assets, dependants): headings shaded,
 * a row for each item, and blank rows to write in when there are none.
 */
export function renderRepeater(
  data: RepeaterData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
  part?: RowWindow,
) {
  const columns = data.columns ?? [];
  if (columns.length === 0) return null;
  const arrayData = data.variableName ? resolveNestedKey(formData, data.variableName) : null;
  const items: Record<string, unknown>[] = Array.isArray(arrayData) ? arrayData : [];
  const blank = items.length === 0 ? blankRowsOf(data) : 0;
  const rows: Array<Record<string, unknown> | null> = [
    ...items,
    ...Array.from({ length: blank }, () => null),
  ];

  return (
    <div>
      {data.title && (
        <div className="nwf-bar is-quiet">
          <h2>{data.title}</h2>
        </div>
      )}
      <table className="nwf-grid">
        <colgroup>
          {columns.map((col, i) => (
            <col key={i} style={col.width ? { width: col.width } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th key={i} scope="col">
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {windowed(rows, part).map(([item, r]) => (
            <tr key={r}>
              {columns.map((col, i) => (
                <td key={i}>{item ? cellText(item[col.key]) : null}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function cellText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** A numbered clause, its title and its text, with `{{key}}` and `{key}` filled in. */
export function renderSmartClause(
  data: SmartClauseData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
) {
  // Content is now HTML from RichTextEditor. Variables are stored as:
  // - <span class="variable-tag">{{key}}</span> (from RichTextEditor variable button)
  // - {key} or {{key}} (from legacy plain-text input)
  // Resolve both patterns against formData.
  let resolvedContent = data.content || '';

  // Pattern 1: resolve {{key}} (double-brace) — used by RichTextEditor and variable-tag spans
  resolvedContent = resolvedContent.replace(/\{\{([^}]+)\}\}/g, (_match: string, key: string) => {
    const resolved = resolveNestedKey(formData, key.trim());
    if (resolved || resolved === 0) return String(resolved);
    const variable = data.variables?.find((v) => v.key === key.trim());
    if (variable?.defaultValue) return variable.defaultValue;
    return _match; // Keep unresolved template
  });

  // Pattern 2: resolve {key} (single-brace, legacy) — but skip HTML tags like <span>
  resolvedContent = resolvedContent.replace(
    /\{([a-zA-Z0-9_.]+)\}/g,
    (_match: string, key: string) => {
      const variable = data.variables?.find((v) => v.key === key);
      const resolved = resolveNestedKey(formData, key);
      if (resolved || resolved === 0) return String(resolved);
      if (variable?.defaultValue) return variable.defaultValue;
      return _match;
    },
  );

  return (
    <div className="nwf-clause">
      <span className="nwf-clause-num">{data.clauseNumber || ''}</span>
      <div>
        {data.title && <div className="nwf-clause-title">{data.title}</div>}
        <div
          className="nwf-text"
          dangerouslySetInnerHTML={{ __html: cleanHtml(resolvedContent) }}
        />
      </div>
    </div>
  );
}

/**
 * Signatures that are kept together on one page: a row per signatory, the
 * signature beside the label and the date beside that.
 */
export function renderNonBreakingSignature(data: NonBreakingSignatureData) {
  const signatories = data.signatories ?? [];
  if (signatories.length === 0) return null;
  return (
    <div style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
      <SheetGrid
        rows={signatories.map((signatory): SheetCell[] => [
          { kind: 'label', content: signatory.label },
          { kind: 'answer', className: 'nwf-tall' },
          { kind: 'label', content: 'Date' },
          { kind: 'answer' },
        ])}
      />
    </div>
  );
}
