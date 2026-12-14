/**
 * CalculatorAnswer — the answer side of a public calculator: what is still
 * missing while the figures are not all in, then the answer, its figures, its
 * tables and how it is worked out.
 *
 * It draws whatever `readScreen` says, the same state the admin workspace
 * draws, so the two never disagree about when an answer is ready.
 */
import type { ReactNode } from 'react';
import type { CalculatorScreen } from '../../shared/calculators/screen';
import type { CalculatorField, CalculatorTable } from '../../shared/calculators/types';
import { formatCalculatorNumber } from '../../shared/calculators/format';
import '../styles/calculators.css';

/** A field's label, with its group where the label alone is shared. */
function fieldName(field: CalculatorField): string {
  return field.group ? `${field.label} (${field.group})` : field.label;
}

export function CalculatorAnswer({
  screen,
  nextStep,
  actions,
}: {
  screen: CalculatorScreen;
  /** Shown straight under the answer: what to do about it. */
  nextStep?: ReactNode;
  /** Shown at the foot of the answer's panel, once there is an answer. */
  actions?: ReactNode;
}) {
  const { result, noFigures, waiting, problem } = screen;

  if (!result) {
    return (
      <div className="nwcl-panel nwcl-state" aria-live="polite">
        {noFigures ? (
          <>
            <h2 className="nwcl-state-title">No figures yet</h2>
            <p className="nwcl-state-text">Enter your figures and the answer appears here.</p>
          </>
        ) : waiting.length > 0 ? (
          <>
            <h2 className="nwcl-state-title">Still to enter</h2>
            <p className="nwcl-state-text">{waiting.map(fieldName).join(', ')}.</p>
          </>
        ) : (
          <>
            <h2 className="nwcl-state-title">Check your figures</h2>
            <p className="nwcl-state-text">{problem}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="nwcl-answer">
      <div className="nwcl-panel nwcl-headline-panel">
        <h2 className="nw-eyebrow nwcl-eyebrow">The answer</h2>
        {/* Only the answer is announced: the tables under it change on every
            keystroke and would be re-read row by row. */}
        <p className="nwcl-headline" aria-live="polite">
          {result.headline}
        </p>
        <dl className="nwcl-figures">
          {result.figures.map((figure) => (
            <div key={figure.label} className="nwcl-figure" data-tone={figure.tone ?? 'neutral'}>
              <dt className="nwcl-figure-label">{figure.label}</dt>
              <dd className="nwcl-figure-value nw-mono">
                {formatCalculatorNumber(figure.value, figure.format)}
              </dd>
              {figure.meta && <dd className="nwcl-figure-meta">{figure.meta}</dd>}
            </div>
          ))}
        </dl>
        {actions}
      </div>

      {nextStep}

      {result.tables.map((table) => (
        <ResultTable key={table.title} table={table} />
      ))}

      <div className="nwcl-panel">
        <h2 className="nwcl-panel-title">How this is worked out</h2>
        <ul className="nwcl-notes">
          {result.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ResultTable({ table }: { table: CalculatorTable }) {
  return (
    <div className="nwcl-panel nwcl-table-panel">
      <h2 className="nwcl-panel-title">{table.title}</h2>
      {/* Wide tables scroll inside their panel on a phone, not the page. */}
      <div className="nwcl-table-scroll" tabIndex={0} aria-label={table.title} role="region">
        <table className="nwcl-table" data-columns={table.columns.length}>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column.label} scope="col">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, index) => {
                  const format = table.columns[index]?.format;
                  return (
                    <td key={index} className={format ? 'nw-mono' : undefined}>
                      {typeof cell === 'number' && format
                        ? formatCalculatorNumber(cell, format)
                        : cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
