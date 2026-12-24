import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { FormBlock } from '../builder/types';
import { resolveNestedKey } from '../components/DynamicFormRenderer';
import { renderBlock } from '../components/renderBlock';
import { LetterRenderer } from '../components/LetterRenderer';

// Render the actual printable blocks without the duplicate, hidden measurement copy.
function PrintableBlocks({
  blocks,
  data = {},
}: {
  blocks: FormBlock[];
  data?: Record<string, unknown>;
}) {
  return (
    <>
      {blocks.map((block) => (
        <div key={block.id}>{renderBlock(block, data, resolveNestedKey)}</div>
      ))}
    </>
  );
}

function resultTable() {
  return within(screen.getByRole('columnheader', { name: 'Net income' }).closest('table')!);
}

const income: FormBlock[] = [
  {
    id: 'summary',
    type: 'field_grid',
    data: {
      columns: 3,
      fields: [{ label: 'Net income', key: 'employment.netIncome' }, { label: 'Notes' }],
    },
  },
  {
    id: 'totals',
    type: 'table',
    data: {
      hasColumnHeaders: true,
      hasRowHeaders: true,
      columnHeaders: ['Net income', 'Description'],
      rowHeaders: ['Monthly'],
      rows: [
        {
          id: 'net',
          cells: [
            { type: 'field', value: 'employment.netIncome' },
            { type: 'static', value: 'Amount R{{ employment.netIncome }}' },
          ],
        },
        {
          id: 'gross',
          cells: [
            { type: 'field', value: 'employment.grossIncome' },
            { type: 'static', value: 'Gross R{{employment.grossIncome}}' },
          ],
        },
      ],
    },
  },
];

it('prints zero income in the field grid, direct table cell and interpolated currency', () => {
  render(
    <PrintableBlocks blocks={income} data={{ employment: { netIncome: 0, grossIncome: 125 } }} />,
  );
  expect(screen.getAllByText('0')).toHaveLength(2);
  const table = resultTable();
  expect(table.getByRole('columnheader', { name: 'Net income' })).toBeTruthy();
  expect(table.getByRole('row', { name: 'Monthly 0 Amount R0' })).toBeTruthy();
  expect(table.getByRole('row', { name: 'Row 2 125 Gross R125' })).toBeTruthy();
});

it.each([undefined, null])(
  'keeps missing values (%j) blank in fields and unresolved in static text',
  (netIncome) => {
    render(<PrintableBlocks blocks={income} data={{ employment: { netIncome } }} />);
    expect(
      resultTable()
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['', 'Amount R{{ employment.netIncome }}', '', 'Gross R{{employment.grossIncome}}']);
  },
);

it.each(['{{ fee }}', '{fee}'])(
  'uses a zero fee ahead of the clause default in %s',
  (placeholder) => {
    const blocks: FormBlock[] = [
      {
        id: 'fees',
        type: 'smart_clause',
        data: {
          content: '<p>Annual fee R' + placeholder + '</p>',
          variables: [{ key: 'fee', label: 'Fee', defaultValue: '250' }],
        },
      },
    ];
    const { rerender } = render(<LetterRenderer blocks={blocks} data={{ fee: 0 }} />);
    expect(screen.getByText('Annual fee R0')).toBeTruthy();
    for (const fee of [undefined, null, '']) {
      rerender(<LetterRenderer blocks={blocks} data={{ fee }} />);
      expect(screen.getByText('Annual fee R250')).toBeTruthy();
    }
  },
);

it('prioritises current bank details, falls back per field and prints the debit mandate only on request', () => {
  const block: FormBlock = {
    id: 'mandate',
    type: 'bank_details',
    data: { showAuthorization: true },
  };
  const data = {
    banking: { bankName: 'Current Bank', accountNumber: '00123' },
    bank: {
      bankName: 'Previous Bank',
      branchCode: '0022',
      accountNumber: '00999',
      accountHolderName: 'A Lee',
    },
  };
  const { rerender } = render(<PrintableBlocks blocks={[block]} data={data} />);
  for (const field of ['Current Bank', '00123', '0022', 'A Lee'])
    expect(screen.getByText(field)).toBeTruthy();
  expect(screen.queryByText('Previous Bank')).toBeNull();
  expect(screen.queryByText('00999')).toBeNull();
  expect(screen.getByText(/authorise the Financial Services Provider/i)).toBeTruthy();
  rerender(
    <PrintableBlocks
      blocks={[{ ...block, data: { showAuthorization: false, title: 'Payout account' } }]}
      data={{ bank: data.bank }}
    />,
  );
  expect(screen.getByText('Payout account')).toBeTruthy();
  expect(screen.getByText('00999')).toBeTruthy();
  expect(screen.queryByText('00123')).toBeNull();
  expect(screen.queryByText(/authorise the Financial Services Provider/i)).toBeNull();
});

it('prints the bound identity code one character per box and falls back to the city for missing suburbs', () => {
  const blocks: FormBlock[] = [
    {
      id: 'identity',
      type: 'comb_input',
      data: { charCount: 5, key: 'client.idNumber', value: 'XXXXX' },
    },
    { id: 'address', type: 'address_block', data: { showPostal: true } },
  ];
  const { container, rerender } = render(
    <PrintableBlocks
      blocks={blocks}
      data={{
        client: { idNumber: '01234' },
        address: {
          physicalLine1: 'Unit 10',
          physicalLine2: '1 High St',
          physicalCity: 'Pretoria',
          physicalCode: '0001',
        },
      }}
    />,
  );
  expect(container.textContent).toContain('Identity number01234');
  expect(container.textContent).not.toContain('XXXXX');
  for (const field of ['Unit 10', '1 High St', 'Pretoria', '0001', 'Same as Physical'])
    expect(screen.getByText(field)).toBeTruthy();
  rerender(
    <PrintableBlocks
      blocks={blocks}
      data={{ address: { physicalSuburb: 'Hatfield', physicalCity: 'Pretoria' } }}
    />,
  );
  expect(screen.getByText('Hatfield')).toBeTruthy();
  expect(screen.queryByText('Pretoria')).toBeNull();
  expect(container.textContent).toContain('Identity numberXXXXX');
});

it('provides a row per beneficiary, a total and the requested witness lines', () => {
  const witness: FormBlock = {
    id: 'sign',
    type: 'witness_signature',
    data: { mainLabel: 'Trustee signature', showWitnesses: true },
  };
  const { rerender } = render(
    <PrintableBlocks
      blocks={[{ id: 'shares', type: 'beneficiary_table', data: { rowCount: 5 } }, witness]}
    />,
  );
  const table = screen.getByRole('columnheader', { name: 'Share %' }).closest('table')!;
  expect(table.querySelectorAll('tbody tr')).toHaveLength(5);
  expect(within(table).getByRole('row', { name: 'Total Share 100%' })).toBeTruthy();
  expect(screen.getByText('Trustee signature')).toBeTruthy();
  expect(screen.getAllByText(/^Witness [12]$/)).toHaveLength(2);
  rerender(<PrintableBlocks blocks={[{ ...witness, data: { showWitnesses: false } }]} />);
  expect(screen.getByText('Signature of Client')).toBeTruthy();
  expect(screen.queryByText(/Witness/)).toBeNull();
});

it('renders every consent choice and leaves space for the dated signatures', () => {
  render(
    <PrintableBlocks
      blocks={[
        { id: 'consent', type: 'section_header', data: { number: '1', title: 'Choices' } },
        {
          id: 'channels',
          type: 'checkbox_table',
          data: { columns: ['Email', 'SMS'], rows: ['Reports', 'News'] },
        },
        {
          id: 'frequency',
          type: 'radio_options',
          data: { label: 'Frequency', options: ['Monthly', 'Quarterly'], layout: 'vertical' },
        },
        {
          id: 'sign',
          type: 'signature',
          data: {
            signatories: [
              { label: 'Applicant', key: 'client' },
              { label: 'Adviser', key: 'adviser' },
            ],
            showDate: true,
          },
        },
      ]}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Choices' })).toBeTruthy();
  for (const row of ['Reports', 'News']) {
    const choices = screen.getByText(row).closest('th')!.nextElementSibling!;
    expect(choices.textContent).toContain('Email');
    expect(choices.textContent).toContain('SMS');
  }
  expect(screen.getAllByText('Date')).toHaveLength(2);
  for (const text of ['Frequency', 'Monthly', 'Quarterly', 'Applicant', 'Adviser'])
    expect(screen.getByText(text)).toBeTruthy();
});

it('keeps formatted text and the chosen image dimensions while stripping embedded scripts from print content', () => {
  const { container } = render(
    <PrintableBlocks
      blocks={[
        {
          id: 'intro',
          type: 'text',
          data: { content: '<p>Read <strong>terms</strong></p><script>discard()</script>' },
        },
        { id: 'rule', type: 'spacer', data: { height: '12mm', showLine: true } },
        {
          id: 'diagram',
          type: 'image_asset',
          data: { src: '/sample.png', width: '40%', align: 'center', caption: 'Fee breakdown' },
        },
      ]}
    />,
  );
  expect(screen.getByText('terms').tagName).toBe('STRONG');
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('[style*="12mm"]')?.childElementCount).toBe(1);
  const image = screen.getByRole('img', { name: 'Form Asset' });
  expect(image.getAttribute('src')).toBe('/sample.png');
  expect(image.style.width).toBe('40%');
  expect(screen.getByText('Fee breakdown')).toBeTruthy();
});
