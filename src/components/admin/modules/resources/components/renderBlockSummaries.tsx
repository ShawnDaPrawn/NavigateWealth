/**
 * Client summary, financial table, compliance, risk profile, fine print, office use, clause initials, attachments, callouts.
 * One slice of the printed-form block renderers behind renderBlock.tsx, drawn
 * on the form's grid (`formSheetParts.tsx`).
 */
import { cleanHtml } from '@/utils/safeHtml';
import {
  ClientSummaryData,
  FinancialTableData,
  ComplianceQuestionData,
  RiskProfileData,
  FinePrintData,
  OfficeUseData,
  ClauseInitialData,
  AttachmentPlaceholderData,
  InstructionalCalloutData,
} from '../builder/types';
import type { ResolveFunction } from './renderBlockShared';
import { SheetGrid, TickOptions, type SheetCell } from './formSheetParts';
import { answerFor } from './formSheetValues';

export function renderClientSummary(
  data: ClientSummaryData,
  formData: Record<string, unknown>,
  resolveNestedKey: ResolveFunction,
) {
  const first = (...keys: string[]) =>
    keys.map((key) => resolveNestedKey(formData, key)).find((v) => v !== undefined && v !== '');
  const pair = (label: string, value: unknown): SheetCell[] => [
    { kind: 'label', content: label },
    { kind: 'answer', content: answerFor(value, undefined) },
  ];
  return (
    <SheetGrid
      rows={[
        [{ kind: 'label', span: 4, content: data.title || 'Client details' }],
        [
          ...pair('Full name', first('client.name', 'personalInformation.firstName')),
          ...pair('ID number', first('client.idNumber', 'personalInformation.idNumber')),
        ],
        [...pair('Email', first('client.email')), ...pair('Address', first('client.address'))],
      ]}
    />
  );
}

/** Each line is a label with its amount; blank lines follow for anything else. */
export function renderFinancialTable(data: FinancialTableData) {
  const items = data.items ?? [];
  const symbol = data.currencySymbol || 'R';
  return (
    <table className="nwf-grid">
      <colgroup>
        <col style={{ width: '70%' }} />
        <col style={{ width: '30%' }} />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Description</th>
          <th scope="col" className="nwf-num">
            Amount ({symbol})
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item, i) => (
          <tr key={i}>
            <th scope="row">{item.description}</th>
            <td className="nwf-num">{item.value}</td>
          </tr>
        ))}
        {[0, 1].map((i) => (
          <tr key={`blank-${i}`}>
            <td />
            <td />
          </tr>
        ))}
      </tbody>
      {data.showTotal && (
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td className="nwf-num" />
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** The question, Yes and No beside it, and a row for the details when asked for. */
/** Yes and No beside the question, the answer ticked; the details given, or lines to write them on. */
export function renderComplianceQuestion(
  data: ComplianceQuestionData,
  answer: unknown,
  details: unknown,
) {
  const detailsText = typeof details === 'string' ? details.trim() : '';
  const rows: SheetCell[][] = [
    [
      { kind: 'label', span: 2, content: data.question },
      {
        kind: 'answer',
        span: 2,
        content: <TickOptions options={['Yes', 'No']} isTicked={(option) => option === answer} />,
      },
    ],
  ];
  if (data.showDetails) {
    rows.push([
      { kind: 'label', content: data.detailsLabel || 'If yes, provide details' },
      detailsText
        ? { kind: 'answer', span: 3, content: detailsText }
        : { kind: 'answer', span: 3, className: 'nwf-lines' },
    ]);
  }
  return <SheetGrid rows={rows} />;
}

/** The profiles side by side; the one the author chose is ticked. */
export function renderRiskProfile(data: RiskProfileData) {
  const labels = data.labels?.length
    ? data.labels
    : ['Conservative', 'Cautious', 'Moderate', 'Mod-Aggressive', 'Aggressive'];
  const level = data.level || 3;
  return (
    <SheetGrid
      rows={[
        [
          { kind: 'label', content: 'Risk profile' },
          {
            kind: 'answer',
            span: 3,
            content: <TickOptions options={labels} isTicked={(_, i) => i + 1 === level} />,
          },
        ],
      ]}
    />
  );
}

export function renderFinePrint(data: FinePrintData) {
  if (!data.content) return null;
  return (
    <div
      className="nwf-fine"
      style={{ columnCount: data.columns || 2 }}
      dangerouslySetInnerHTML={{ __html: cleanHtml(data.content) }}
    />
  );
}

export function renderOfficeUse(data: OfficeUseData) {
  const fields = data.fields?.length
    ? data.fields
    : ['FICA Verified', 'Risk Analyzed', 'Loaded on CRM', 'Manager Approved'];
  return (
    <div>
      <div className="nwf-bar is-quiet">
        <h2>{data.title || 'Office use only'}</h2>
      </div>
      <SheetGrid
        rows={[
          [
            { kind: 'label', content: 'Completed' },
            { kind: 'answer', span: 3, content: <TickOptions options={fields} /> },
          ],
          [
            { kind: 'label', content: 'Signed by' },
            { kind: 'answer' },
            { kind: 'label', content: 'Date' },
            { kind: 'answer' },
          ],
        ]}
      />
    </div>
  );
}

/** The clause, and a box beside it for the client's initials. */
export function renderClauseInitial(data: ClauseInitialData) {
  return (
    <SheetGrid
      widths={[78, 10, 12]}
      rows={[
        [
          { kind: 'answer', content: <span className="nwf-text">{data.text}</span> },
          { kind: 'label', content: data.initialLabel || 'Initial' },
          { kind: 'answer', className: 'nwf-lines' },
        ],
      ]}
    />
  );
}

export function renderAttachmentPlaceholder(data: AttachmentPlaceholderData) {
  return (
    <div
      className="nwf-note"
      style={{
        height: data.height || '40mm',
        borderStyle: 'dashed',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {data.label || 'Attach document here'}
    </div>
  );
}

/** A note to whoever fills the form in. A warning or a stop is drawn in ink. */
export function renderInstructionalCallout(data: InstructionalCalloutData) {
  if (!data.text) return null;
  const strong = data.type === 'warning' || data.type === 'stop';
  return (
    <div
      className="nwf-note"
      style={strong ? { borderColor: '#0d1626', fontWeight: 600, color: '#0d1626' } : undefined}
    >
      {data.text}
    </div>
  );
}
