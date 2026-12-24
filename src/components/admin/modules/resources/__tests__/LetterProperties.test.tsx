import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PropertiesPanel } from '../builder/PropertiesPanel';
import type { LetterMeta } from '../templates/LetterheadPdfLayout';

function editLetter(initial: LetterMeta) {
  const onSave = vi.fn<(next: LetterMeta) => void>();
  function Letter() {
    const [meta, setMeta] = useState(initial);
    return (
      <PropertiesPanel
        block={null}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        category="Letters"
        letterMeta={meta}
        onLetterMetaChange={(next) => {
          onSave(next);
          setMeta(next);
        }}
      />
    );
  }
  render(<Letter />);
  return () => onSave.mock.lastCall![0];
}
function enter(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

it('converts single-recipient letters to an editable recipient list without resurrecting removed details', () => {
  const current = editLetter({
    recipientName: 'Ola',
    recipientTitle: 'Chair',
    recipientCompany: 'Example Trust',
    recipientAddress: 'Unit 1',
    subject: 'Review',
  });
  const group = within(screen.getByRole('group', { name: 'Recipient' }));
  enter(group.getByDisplayValue('Ola'), 'Ola K');
  expect(current()).toEqual({
    subject: 'Review',
    recipients: [{ name: 'Ola K', title: 'Chair', company: 'Example Trust', address: 'Unit 1' }],
  });
  fireEvent.click(group.getByRole('button', { name: 'Add' }));
  enter(group.getAllByPlaceholderText(/John Smith/)[1], 'Ren');
  enter(group.getAllByPlaceholderText(/Financial Director/)[1], 'Trustee');
  enter(group.getAllByPlaceholderText(/ABC Holdings/)[1], 'Second Trust');
  enter(group.getAllByPlaceholderText(/Main Street/)[1], 'Unit 2\nPretoria');
  fireEvent.click(group.getAllByTitle('Remove recipient')[0]);
  expect(current().recipients).toEqual([
    { name: 'Ren', title: 'Trustee', company: 'Second Trust', address: 'Unit 2\nPretoria' },
  ]);
  expect(group.queryByDisplayValue('Ola K')).toBeNull();
  fireEvent.click(group.getByTitle('Remove recipient'));
  expect(group.getByText(/No recipients added/)).toBeTruthy();
  expect(current().recipients).toBeUndefined();
  expect(current().subject).toBe('Review');
});

it('changes signatories while keeping the closing and removing obsolete signing lines', () => {
  const current = editLetter({
    signatoryName: 'Lee',
    signatoryTitle: 'Planner',
    closing: 'Regards',
  });
  const group = within(screen.getByRole('group', { name: /Closing & Signatories/ }));
  enter(group.getByDisplayValue('Planner'), 'Adviser');
  expect(current()).toEqual({
    signatories: [{ name: 'Lee', title: 'Adviser' }],
    closing: 'Regards',
  });
  fireEvent.click(group.getByRole('button', { name: 'Add' }));
  enter(group.getAllByPlaceholderText(/Jane van/)[1], 'Kim');
  fireEvent.click(group.getAllByTitle('Remove signatory')[0]);
  expect(current().signatories?.map((person) => person.name)).toEqual(['Kim']);
  fireEvent.click(group.getByTitle('Remove signatory'));
  expect(group.getByText(/No signatories added/)).toBeTruthy();
  expect(current().signatories).toBeUndefined();
  expect(current().closing).toBe('Regards');
});

it('resets only typography after entering letter details and lets the date revert to today', () => {
  const current = editLetter({});
  enter(screen.getByLabelText('Date'), '1 June 2026');
  enter(screen.getByLabelText('Subject'), 'Valuation');
  enter(screen.getByLabelText('Reference Number'), 'NW/99');
  enter(screen.getByLabelText('Closing'), 'Kind regards');
  const [size, spacing] = screen.getAllByRole('slider');
  enter(size, '11.5');
  enter(spacing, '1.4');
  const details = { subject: 'Valuation', reference: 'NW/99', closing: 'Kind regards' };
  expect(current()).toEqual({ ...details, date: '1 June 2026', fontSize: 11.5, lineHeight: 1.4 });
  fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
  enter(screen.getByLabelText('Date'), '');
  expect(current()).toEqual(details);
  expect(screen.getByText('Font Size (10px)')).toBeTruthy();
  expect(screen.getByText('Line Spacing (1.65x)')).toBeTruthy();
});

it('applies block actions and visibility to the selected section and keeps page breaks unconditional', () => {
  const onMove = vi.fn(),
    onDelete = vi.fn(),
    onUpdate = vi.fn(),
    onDuplicate = vi.fn();
  const onUpdateRule = vi.fn();
  const actions = { onMove, onDelete, onUpdate, onDuplicate, onUpdateRule };
  const data = { title: 'Client', number: '2' };
  const { rerender } = render(<PropertiesPanel block={null} {...actions} />);
  expect(screen.getByRole('complementary', { name: 'This form' })).toBeTruthy();
  rerender(
    <PropertiesPanel
      block={{ id: 'customer', type: 'section_header', data }}
      blocks={[
        {
          id: 'income',
          type: 'field_grid',
          data: { fields: [{ label: 'Amount', key: 'amount' }] },
        },
      ]}
      isLast
      {...actions}
    />,
  );
  fireEvent.click(screen.getByText('Show when'));
  fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
  expect(onUpdateRule).toHaveBeenCalledWith('customer', {
    matchAny: false,
    conditions: [{ fieldKey: '', operator: 'equals', value: '' }],
  });
  fireEvent.click(screen.getByTitle(/Move down/));
  fireEvent.click(screen.getByTitle(/Move up/));
  expect(onMove).toHaveBeenCalledExactlyOnceWith('customer', 'up');
  fireEvent.click(screen.getByTitle(/Duplicate/));
  expect(onDuplicate).toHaveBeenCalledWith('customer');
  fireEvent.click(screen.getByTitle(/Delete/));
  expect(onDelete).toHaveBeenCalledWith('customer');
  rerender(<PropertiesPanel block={{ id: 'break', type: 'page_break', data: {} }} {...actions} />);
  expect(screen.queryByText('Show when')).toBeNull();
});
