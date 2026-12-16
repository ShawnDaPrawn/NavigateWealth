/**
 * The printed form, completed: the answers a client gave, each in its place
 * on the form's grid, read under the keys the fill renderers save them by.
 */
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, within } from '@testing-library/react';
import { renderBlock } from '../renderBlock';
import { DynamicFormRenderer, resolveNestedKey } from '../DynamicFormRenderer';
import { InteractiveFormRenderer } from '../../builder/InteractiveFormRenderer';
import type { FormBlock } from '../../builder/types';

const draw = (block: unknown, answers: Record<string, unknown> = {}) =>
  render(
    <div>{renderBlock(block as FormBlock, answers, resolveNestedKey, { answered: true })}</div>,
  );

/** The options whose box is ticked. */
const ticked = (el: Element) =>
  Array.from(el.querySelectorAll('.nwf-tick'))
    .filter((tick) => tick.querySelector('svg'))
    .map((tick) => tick.textContent);

const cells = (el: Element) => Array.from(el.querySelectorAll('td')).map((td) => td.textContent);

const grid = {
  id: 'g1',
  type: 'field_grid',
  data: {
    columns: 2,
    fields: [
      { label: 'Full name', key: 'fullName' },
      { label: 'Occupation' },
      { label: 'Employer' },
    ],
  },
};
const choice = {
  id: 'r1',
  type: 'radio_options',
  data: { label: 'Premium frequency', options: ['Monthly', 'Annually'] },
};
const pep = {
  id: 'q1',
  type: 'compliance_question',
  data: { question: 'Are you a PEP?', showDetails: true, detailsLabel: 'If yes, give details' },
};
const services = {
  id: 'c1',
  type: 'checkbox_table',
  data: { columns: ['Yes', 'No'], rows: ['Risk planning', 'Tax planning'] },
};
const signature = {
  id: 's1',
  type: 'signature',
  data: { showDate: true, signatories: [{ label: 'Client signature', key: '' }] },
};

describe('a completed form prints', () => {
  it('a details grid’s answers, under a question’s own key or the one its block gives it', () => {
    const { container } = draw(grid, {
      fullName: 'Thabo Mokoena',
      field_g1_1: 'Engineer',
      field_g1_2: 'Eskom',
    });
    expect(cells(container)).toEqual(['Thabo Mokoena', 'Engineer', 'Eskom']);
  });

  it('the option chosen, ticked', () => {
    expect(ticked(draw(choice, { radio_r1: 'Annually' }).container)).toEqual(['Annually']);
    expect(ticked(draw(choice).container)).toEqual([]);
  });

  it('a yes or no answer ticked, and the details given in place of lines to write on', () => {
    const { container } = draw(pep, { comp_q1: 'Yes', comp_q1_details: 'Municipal councillor' });
    expect(ticked(container)).toEqual(['Yes']);
    expect(cells(container)).toContain('Municipal councillor');
    expect(container.querySelector('.nwf-lines')).toBeNull();
    expect(draw(pep).container.querySelector('.nwf-lines')).not.toBeNull();
  });

  it('each box of a tick grid that was ticked', () => {
    const short = draw(services, { chk_c1_0_0: true, chk_c1_1_1: true, chk_c1_1_0: false });
    expect(ticked(short.container)).toEqual(['Yes', 'No']);

    const wide = draw(
      { ...services, data: { ...services.data, columns: ['Invest', 'Divest', 'Hold', 'Review'] } },
      { chk_c1_1_2: true },
    );
    const rows = Array.from(wide.container.querySelectorAll('tbody tr'));
    expect(rows[0].querySelectorAll('svg')).toHaveLength(0);
    const boxes = Array.from(rows[1].querySelectorAll('td'));
    expect(boxes.map((td) => !!td.querySelector('svg'))).toEqual([false, false, true, false]);
  });

  it('a name typed to sign, in the signature cell', () => {
    const { container } = draw(signature, { sig_s1_0: 'Thabo Mokoena' });
    const cell = container.querySelector('td');
    expect(cell?.textContent).toBe('Thabo Mokoena');
    expect(cell?.className).toBe('nwf-tall nwf-signed');
    expect(draw(signature).container.querySelector('td')?.className).toBe('nwf-tall');
  });
});

describe('the blank form', () => {
  const section = {
    id: 'k1',
    type: 'container',
    data: { conditionVariable: 'hasChildren', conditionValue: 'Yes', blocks: [grid] },
  };

  it('prints a conditional section’s questions whatever its condition', () => {
    const blank = render(
      <div>{renderBlock(section as FormBlock, {}, resolveNestedKey, { blank: true })}</div>,
    );
    expect(blank.container.textContent).toContain('Full name');
    expect(draw(section, { hasChildren: 'No' }).container.textContent).toBe('');
    expect(draw(section, { hasChildren: 'Yes' }).container.textContent).toContain('Full name');
  });
});

describe('the completed form', () => {
  const asked = {
    id: 'g2',
    type: 'field_grid',
    data: { columns: 1, fields: [{ label: 'Position held', key: 'position' }] },
    visibilityRule: {
      matchAny: false,
      conditions: [{ fieldKey: 'comp_q1', operator: 'equals', value: 'Yes' }],
    },
  };
  const page = (container: HTMLElement) => container.querySelector('.pdf-viewport') as HTMLElement;

  it('leaves out a question the answers skip; the blank form keeps every question', () => {
    const blocks = [pep, asked] as unknown as FormBlock[];
    const completed = render(<DynamicFormRenderer blocks={blocks} answers={{ comp_q1: 'No' }} />);
    expect(page(completed.container).textContent).not.toContain('Position held');
    completed.unmount();

    const yes = render(<DynamicFormRenderer blocks={blocks} answers={{ comp_q1: 'Yes' }} />);
    expect(page(yes.container).textContent).toContain('Position held');
    yes.unmount();

    const blank = render(<DynamicFormRenderer blocks={blocks} />);
    expect(page(blank.container).textContent).toContain('Position held');
  });

  it('leaves out a skipped question inside a conditional section too', () => {
    const section = { id: 'k1', type: 'container', data: { blocks: [asked] } };
    const blocks = [pep, section] as unknown as FormBlock[];
    const { container } = render(
      <DynamicFormRenderer blocks={blocks} answers={{ comp_q1: 'No' }} />,
    );
    expect(page(container).textContent).not.toContain('Position held');
  });

  it('prints the client’s answer over a pre-filled detail', () => {
    const { container } = render(
      <DynamicFormRenderer
        blocks={[grid] as unknown as FormBlock[]}
        data={{ fullName: 'From the record' }}
        answers={{ fullName: 'As the client typed it' }}
      />,
    );
    expect(page(container).textContent).toContain('As the client typed it');
  });

  it('still prints its letterhead when the answers skip every question', () => {
    const { container } = render(
      <DynamicFormRenderer
        blocks={[asked] as unknown as FormBlock[]}
        answers={{ comp_q1: 'No' }}
      />,
    );
    expect(container.querySelectorAll('.pdf-page')).toHaveLength(1);
    expect(page(container).textContent).not.toContain('Position held');
  });
});

describe('what the Fill view saves, the printed form prints', () => {
  afterEach(() => vi.restoreAllMocks());

  function FillAndPrint({ blocks }: { blocks: FormBlock[] }) {
    const [answers, setAnswers] = useState<Record<string, unknown>>({});
    return (
      <>
        <div data-testid="fill">
          <InteractiveFormRenderer
            blocks={blocks}
            responses={answers}
            onChange={(key, value) => setAnswers((prev) => ({ ...prev, [key]: value }))}
          />
        </div>
        <div data-testid="print">
          <DynamicFormRenderer blocks={blocks} formName="Test" answers={answers} />
        </div>
      </>
    );
  }

  it('for every kind of question', () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Thabo Mokoena');
    const blocks = [grid, choice, pep, services, signature] as unknown as FormBlock[];
    const { getByTestId } = render(<FillAndPrint blocks={blocks} />);
    const fill = within(getByTestId('fill'));

    const [fullName, occupation, employer, details] = fill.getAllByRole('textbox');
    fireEvent.change(fullName, { target: { value: 'Thabo Mokoena' } });
    fireEvent.change(occupation, { target: { value: 'Engineer' } });
    fireEvent.change(employer, { target: { value: 'Eskom' } });
    fireEvent.click(fill.getByRole('radio', { name: 'Annually' }));
    fireEvent.click(fill.getByRole('radio', { name: 'Yes' }));
    fireEvent.change(details, { target: { value: 'Municipal councillor' } });
    fireEvent.click(fill.getAllByRole('checkbox')[3]);
    fireEvent.click(fill.getByText('Click to Sign'));

    const printed = getByTestId('print').querySelector('.pdf-viewport') as HTMLElement;
    const text = cells(printed);
    for (const answer of ['Thabo Mokoena', 'Engineer', 'Eskom', 'Municipal councillor']) {
      expect(text).toContain(answer);
    }
    // Annually; Yes to the PEP question; No for tax planning.
    expect(ticked(printed)).toEqual(['Annually', 'Yes', 'No']);
    expect(printed.querySelector('.nwf-signed')?.textContent).toBe('Thabo Mokoena');
  });
});
