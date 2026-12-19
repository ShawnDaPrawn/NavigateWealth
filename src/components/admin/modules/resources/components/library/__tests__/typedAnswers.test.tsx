/**
 * Answers typed on a form's page, which was the builder's Fill and Print
 * views until the builder came to only build (2026-12-19). The page prints
 * the blank form, every question in, until something is answered; then a
 * completed copy, with the questions the answers skip left out. Typed
 * answers go over the client's details, and nothing typed is saved.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '../../../types';
import { FormPages } from '../FormPages';
import { FormView } from '../FormView';
import { givenAnswers } from '../givenAnswers';

vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true, isSuperAdmin: false, isLoading: false }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/components/shared/pdf/pdfPrint', () => ({ printPdfPreview: vi.fn(() => true) }));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (c: unknown) => void }) => (
    <>
      <button
        onClick={() =>
          onSelect({
            id: 'c2',
            firstName: 'Sipho',
            lastName: 'Dlamini',
            email: 's@example.com',
            profile: { firstName: 'Sipho', lastName: 'Dlamini', phoneNumber: '0831234567' },
          })
        }
      >
        Pick Sipho
      </button>
      <button
        onClick={() =>
          onSelect({
            id: 'c3',
            firstName: 'Lerato',
            lastName: 'Khumalo',
            email: 'l@example.com',
            profile: { firstName: 'Lerato', lastName: 'Khumalo' },
          })
        }
      >
        Pick Lerato
      </button>
    </>
  ),
}));

const blocks = [
  {
    id: 'g0',
    type: 'field_grid',
    data: { columns: 2, fields: [{ label: 'First name', key: 'profile_first_name' }] },
  },
  { id: 'q1', type: 'compliance_question', data: { question: 'Are you a PEP?' } },
  {
    id: 'g1',
    type: 'field_grid',
    data: { columns: 1, fields: [{ label: 'Position held', key: 'position' }] },
    visibilityRule: {
      matchAny: false,
      conditions: [{ fieldKey: 'comp_q1', operator: 'equals', value: 'Yes' }],
    },
  },
  {
    id: 'k1',
    type: 'container',
    data: {
      conditionVariable: 'hasChildren',
      conditionOperator: 'equals',
      conditionValue: 'Yes',
      blocks: [
        {
          id: 'g2',
          type: 'field_grid',
          data: { columns: 1, fields: [{ label: 'Names of children', key: 'children' }] },
        },
      ],
    },
  },
];

const health = {
  id: 'f1',
  name: 'Health check',
  category: 'Forms',
  renderer: 'dynamic',
  blocks,
} as unknown as FormDefinition;
const letter = {
  id: 'l1',
  name: 'Welcome letter',
  category: 'Letters',
  renderer: 'letter',
  blocks: [],
  letterMeta: { subject: 'Welcome' },
} as unknown as FormDefinition;

const pagesText = () =>
  (document.querySelector('[data-pdf-export-root]') as HTMLElement).textContent ?? '';

describe('the printed pages', () => {
  const draw = async (answers?: Record<string, unknown>) => {
    const view = render(<FormPages forms={[health]} data={{}} answers={answers} />);
    await screen.findAllByText('Are you a PEP?');
    return view;
  };

  it('print the blank form, every question in, until the form is answered', async () => {
    await draw();
    expect(pagesText()).toContain('Position held');
    // A section shown when a question is answered is on the blank form too.
    expect(pagesText()).toContain('Names of children');
  });

  it('print a completed copy, leaving out the questions the answers skip', async () => {
    await draw({ comp_q1: 'No' });
    expect(pagesText()).not.toContain('Position held');
    expect(pagesText()).not.toContain('Names of children');
  });

  it('print a question, and a section, whose condition the answers meet', async () => {
    await draw({ comp_q1: 'Yes', position: 'Councillor', hasChildren: 'Yes' });
    expect(pagesText()).toContain('Councillor');
    expect(pagesText()).toContain('Names of children');
  });
});

describe('FormView: typing answers', () => {
  const view = (forms: FormDefinition[]) =>
    render(
      <FormView forms={forms} rootLabel="Forms" canEdit onBack={() => {}} onEdit={() => {}} />,
    );

  it('answers the form on its page, prints the answers, and clears them', async () => {
    view([health]);
    const type = screen.getByRole('button', { name: 'Type answers' });
    expect(type.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(type);
    expect(type.getAttribute('aria-expanded')).toBe('true');
    const answers = screen.getByRole('region', { name: 'Answers' });
    expect(within(answers).getByRole('status').textContent).toBe(
      'Printed on the form, never saved',
    );

    fireEvent.click(await within(answers).findByRole('radio', { name: 'No' }));
    expect(within(answers).getByRole('status').textContent).toBe('1 answer typed');
    await waitFor(() => expect(pagesText()).not.toContain('Position held'));

    fireEvent.click(within(answers).getByRole('button', { name: 'Clear answers' }));
    expect(within(answers).getByRole('status').textContent).toBe(
      'Printed on the form, never saved',
    );
    // Found with Codex's client-change test: the choice stayed ticked on
    // screen once its answer was cleared (the group went uncontrolled).
    expect(within(answers).getByRole('radio', { name: 'No' }).getAttribute('aria-checked')).toBe(
      'false',
    );
    await waitFor(() => expect(pagesText()).toContain('Position held'));

    fireEvent.click(screen.getByRole('button', { name: 'Hide answers' }));
    expect(screen.queryByRole('region', { name: 'Answers' })).toBeNull();
  });

  it('starts the answers from the client’s details, and prints a correction over them', async () => {
    view([health]);
    fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Sipho' }));
    fireEvent.click(screen.getByRole('button', { name: 'Type answers' }));
    const answers = screen.getByRole('region', { name: 'Answers' });
    const firstName = (await within(answers).findByDisplayValue('Sipho')) as HTMLInputElement;

    fireEvent.change(firstName, { target: { value: 'Sipho James' } });
    await waitFor(() => expect(pagesText()).toContain('Sipho James'));
  });

  // Codex on #843: a cleared box was dropped when nothing else was typed, so
  // the client's original detail printed again.
  it('prints a box cleared of the client’s detail as blank', async () => {
    view([health]);
    fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Sipho' }));
    await waitFor(() => expect(pagesText()).toContain('Sipho'));
    fireEvent.click(screen.getByRole('button', { name: 'Type answers' }));
    const answers = screen.getByRole('region', { name: 'Answers' });
    fireEvent.change(await within(answers).findByDisplayValue('Sipho'), {
      target: { value: '' },
    });
    await waitFor(() => expect(pagesText()).not.toContain('Sipho'));
    // A cleared box answers nothing: every question still prints.
    expect(pagesText()).toContain('Position held');
  });

  // Codex on #843: answers typed for one client printed over the next one's
  // details, a PDF with two people's answers in it.
  it('starts the answers again for another client, or for the blank form', async () => {
    view([health]);
    fireEvent.click(screen.getByRole('button', { name: 'A client’s details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Sipho' }));
    fireEvent.click(screen.getByRole('button', { name: 'Type answers' }));
    const answers = () => screen.getByRole('region', { name: 'Answers' });
    fireEvent.click(await within(answers()).findByRole('radio', { name: 'No' }));
    await waitFor(() => expect(pagesText()).not.toContain('Position held'));

    fireEvent.click(screen.getByRole('button', { name: 'Pick Lerato' }));
    expect(within(answers()).getByRole('status').textContent).toBe(
      'Printed on the form, never saved',
    );
    await waitFor(() => expect(pagesText()).toContain('Position held'));
    expect(await within(answers()).findByDisplayValue('Lerato')).toBeTruthy();

    fireEvent.click(within(answers()).getByRole('radio', { name: 'No' }));
    expect(within(answers()).getByRole('status').textContent).toBe('1 answer typed');
    fireEvent.click(screen.getByRole('button', { name: 'Blank' }));
    expect(within(answers()).getByRole('status').textContent).toBe(
      'Printed on the form, never saved',
    );
  });

  // Found in the browser at 360px: the Consent form's "I ____…" line, one
  // long word of underscores, pushed the page 62px sideways.
  it('wraps a long word in the answers rather than widening the page', async () => {
    view([health]);
    fireEvent.click(screen.getByRole('button', { name: 'Type answers' }));
    const answers = screen.getByRole('region', { name: 'Answers' });
    const question = await within(answers).findByText('Are you a PEP?');
    expect(question.closest('.break-words')).not.toBeNull();
  });

  it('offers no answers for a letter, which asks nothing', () => {
    view([letter]);
    expect(screen.queryByRole('button', { name: 'Type answers' })).toBeNull();
  });
});

describe('the typed answers', () => {
  it('count text typed, an option chosen, a box ticked and a row added', () => {
    const answers = givenAnswers({
      name: 'Thabo',
      blank: '  ',
      ticked: true,
      unticked: false,
      rows: [{ name: 'Lebo' }],
      noRows: [],
      cancelled: null,
      age: 42,
    });
    expect(answers.map(([key]) => key)).toEqual(['name', 'ticked', 'rows', 'age']);
  });
});
