/** The compiled Record of Advice as the adviser reads it before finalising. */
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { RoAAdviserSnapshot, RoACompiledModule } from '../../../types';
import { renderAuditTrail, renderCompiledModule, renderCompiledSection } from '../roaReviewRender';

it('shows a section as it will be printed: its lists, tables and emphasis', () => {
  render(
    <>
      {renderCompiledSection(
        {
          id: 'costs',
          title: 'Costs',
          content:
            'He pays **1.5%** a year.\n1. First step\n\n| Fund | Share |\n|---|---|\n| Balanced | 60% |',
        },
        0,
      )}
    </>,
  );
  expect(screen.getByText('1.5%').tagName).toBe('STRONG');
  expect(screen.getByRole('listitem').textContent).toBe('First step');
  const table = screen.getByRole('table');
  expect(within(table).getByRole('columnheader', { name: 'Fund' })).toBeTruthy();
  expect(within(table).getByRole('cell', { name: '60%' })).toBeTruthy();
});

it('keeps the lines of an answer that was typed on more than one', () => {
  render(
    renderCompiledModule({
      moduleId: 'm',
      title: 'New investment',
      category: 'Investments',
      contractVersion: 1,
      summary: '',
      outputValues: [{ label: 'Why', value: 'He asked for it.\nNot before 2027' }],
      sections: [],
      evidence: [],
      disclosures: [],
    } as unknown as RoACompiledModule),
  );
  expect(screen.getByText(/He asked for it/).className).toMatch(/whitespace-pre-line/);
});

it('names the adviser in the audit trail, and gives the number of anybody else', () => {
  const event = (id: string, createdBy: string) => ({
    id,
    action: 'compiled',
    summary: 'RoA compiled',
    createdAt: new Date(2026, 11, 29, 5, 31).toISOString(),
    createdBy,
  });
  render(
    renderAuditTrail([event('1', 'staff-1'), event('2', 'staff-2')], {
      adviserId: 'staff-1',
      displayName: 'Thandi Adviser',
    } as RoAAdviserSnapshot),
  );
  expect(screen.getByText('29 Dec 2026, 05:31 | Thandi Adviser')).toBeTruthy();
  expect(screen.getByText('29 Dec 2026, 05:31 | User staff-2')).toBeTruthy();
});
