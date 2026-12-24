import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { resolveNestedKey } from '../modules/resources/components/DynamicFormRenderer';
import {
  renderClientSummary,
  renderFinancialTable,
  renderComplianceQuestion,
  renderAttachmentPlaceholder,
  renderOfficeUse,
  renderInstructionalCallout,
} from '../modules/resources/components/renderBlockSummaries';

describe('Printable client evidence', () => {
  it('prefers the client name and fills a missing identity number from personal information', () => {
    const fields = {
      client: { name: 'Maya Nkosi', email: 'maya@example.test' },
      personalInformation: { firstName: 'Maya', idNumber: 'TEST-123' },
    };
    const { rerender } = render(
      renderClientSummary({ title: 'Applicant' }, fields, resolveNestedKey),
    );
    expect(screen.getByText('Maya Nkosi')).toBeTruthy();
    expect(screen.getByText('TEST-123')).toBeTruthy();
    expect(screen.getByText('maya@example.test')).toBeTruthy();

    rerender(
      renderClientSummary(
        { title: '' },
        { personalInformation: fields.personalInformation },
        resolveNestedKey,
      ),
    );
    expect(screen.getByText('Client details')).toBeTruthy();
    expect(screen.getByText('Maya')).toBeTruthy();
    expect(screen.getByText('Email').nextElementSibling?.textContent).toBe('');
  });

  it('preserves each asset value and leaves an explicitly empty schedule ready for handwriting', () => {
    const settings = { currencySymbol: 'USD', showTotal: false };
    const { rerender } = render(
      renderFinancialTable({
        ...settings,
        items: [
          { description: 'Cash', value: '123.45' },
          { description: 'Bonds', value: '0.00' },
        ],
      }),
    );
    expect(screen.getByRole('columnheader', { name: 'Amount (USD)' })).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /Cash/ })).getByText('123.45')).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /Bonds/ })).getByText('0.00')).toBeTruthy();
    expect(screen.queryByText('Total')).toBeNull();

    rerender(renderFinancialTable({ ...settings, items: [], currencySymbol: '' }));
    expect(screen.getByRole('columnheader', { name: 'Amount (R)' })).toBeTruthy();
    const cells = screen.getAllByRole('cell');
    expect(cells).toHaveLength(4);
    expect(cells.every((cell) => cell.textContent === '')).toBe(true);
  });

  it('prints follow-up instructions and supporting evidence fields only where requested', () => {
    const question = { question: 'Are funds held overseas?', detailsLabel: 'List the countries' };
    const { rerender } = render(
      <>
        {renderComplianceQuestion({ ...question, showDetails: true }, 'Yes', 'France')}
        {renderInstructionalCallout({ type: 'warning', text: 'Include the latest statement.' })}
        {renderAttachmentPlaceholder({ label: 'Overseas statement', height: '55mm' })}
        {renderOfficeUse({ title: 'Review', fields: ['Statement checked'] })}
      </>,
    );
    expect(screen.getByText('List the countries')).toBeTruthy();
    expect(screen.getByText('France')).toBeTruthy();
    expect(screen.getByText('Include the latest statement.')).toBeTruthy();
    expect(screen.getByText('Overseas statement').style.height).toBe('55mm');
    expect(screen.getByText('Statement checked')).toBeTruthy();
    expect(screen.queryByText('FICA Verified')).toBeNull();

    rerender(renderComplianceQuestion({ ...question, showDetails: false }, 'No', 'France'));
    expect(screen.getByText(question.question)).toBeTruthy();
    expect(screen.queryByText('List the countries')).toBeNull();
    expect(screen.queryByText('France')).toBeNull();
    expect(screen.getByText('Yes')).toBeTruthy();
    expect(screen.getByText('No')).toBeTruthy();
  });
});
