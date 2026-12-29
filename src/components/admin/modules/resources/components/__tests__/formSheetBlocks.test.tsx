/**
 * The printed form's blocks: a question in a label cell, its answer in a
 * separate answer cell beside it, several pairs to a row.
 */
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { renderBlock } from '../renderBlock';
import { resolveNestedKey } from '../DynamicFormRenderer';
import { BLOCK_REGISTRY } from '../../builder/registry';
import type { FormBlock } from '../../builder/types';
import { formBlockClass } from '../../templates/formSheet';
import { FORM_PAGE_CSS } from '../../templates/FormPdfLayout';
import { LETTER_CSS } from '../../templates/LetterheadPdfLayout';

const draw = (block: unknown, data: Record<string, unknown> = {}, design = false) =>
  render(<div>{renderBlock(block as FormBlock, data, resolveNestedKey, { design })}</div>);

const rowsOf = (container: HTMLElement) => Array.from(container.querySelectorAll('tbody tr'));
const cellText = (row: Element, tag: 'th' | 'td') =>
  Array.from(row.querySelectorAll(tag)).map((cell) => cell.textContent);

const consentDetails = {
  id: 'g',
  type: 'field_grid',
  data: {
    columns: 2,
    fields: [
      { label: 'Title', key: 'title' },
      { label: 'Full Name', key: 'fullName', required: true },
      { label: 'ID / Passport Number', key: 'idNumber', required: true },
      { label: 'Date of Birth', key: 'dateOfBirth' },
      { label: 'Email Address', key: 'email', required: true },
    ],
  },
};

describe('a details grid', () => {
  it('puts each question in a label cell and its answer in the cell beside it', () => {
    const { container } = draw(consentDetails, { fullName: 'Thabo Mokoena', title: 'Mr' });
    const rows = rowsOf(container);
    expect(rows).toHaveLength(3);
    expect(cellText(rows[0], 'th')).toEqual(['Title', 'Full Name *']);
    expect(cellText(rows[0], 'td')).toEqual(['Mr', 'Thabo Mokoena']);
    expect(cellText(rows[1], 'th')).toEqual(['ID / Passport Number *', 'Date of Birth']);
  });

  it('lets the last question of a short row take the rest of it', () => {
    const { container } = draw(consentDetails);
    const last = rowsOf(container)[2];
    expect(cellText(last, 'th')).toEqual(['Email Address *']);
    expect(last.querySelector('td')?.getAttribute('colspan')).toBe('3');
  });

  it('fits as many questions to a row as it has columns', () => {
    const { container } = draw({
      ...consentDetails,
      data: { ...consentDetails.data, columns: 3 },
    });
    const rows = rowsOf(container);
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelectorAll('th')).toHaveLength(3);
    expect(container.querySelectorAll('col')).toHaveLength(6);
  });

  it('puts a long answer under its label, across the grid, as tall as its lines', () => {
    const { container } = draw(
      {
        id: 'n',
        type: 'field_grid',
        data: {
          columns: 2,
          fields: [
            { label: 'Client full name', key: 'name' },
            { label: 'Your investment goal is', key: 'goal', lines: 5 },
            { label: 'Client ID number', key: 'id' },
            { label: 'Client email', key: 'email' },
          ],
        },
      },
      { goal: 'Retire at 60\nwith the house paid off' },
    );
    const rows = rowsOf(container);
    expect(rows).toHaveLength(4);
    expect(cellText(rows[0], 'th')).toEqual(['Client full name']);
    expect(rows[0].querySelector('td')?.getAttribute('colspan')).toBe('3');
    expect(cellText(rows[1], 'th')).toEqual(['Your investment goal is']);
    expect(rows[1].querySelector('td')).toBeNull();
    expect(rows[1].querySelector('th')?.getAttribute('colspan')).toBe('4');
    const box = rows[2].querySelector('td') as HTMLElement;
    expect(rows[2].querySelector('th')).toBeNull();
    expect(box.getAttribute('colspan')).toBe('4');
    expect(box.className).toBe('nwf-long');
    expect(box.style.height).toBe('30mm');
    expect(box.textContent).toBe('Retire at 60\nwith the house paid off');
    expect(cellText(rows[3], 'th')).toEqual(['Client ID number', 'Client email']);
  });

  it('shows on the builder page where a pre-filled answer comes from, and nothing in print', () => {
    const builder = draw(consentDetails, {}, true);
    expect(builder.container.querySelector('.nwf-chip')?.textContent).toBe('title');
    const printed = draw(consentDetails);
    expect(printed.container.querySelector('.nwf-chip')).toBeNull();
  });
});

describe('the other blocks', () => {
  it('opens a section with a numbered bar', () => {
    const { container } = draw({
      id: 'h',
      type: 'section_header',
      data: { number: '1.', title: 'CLIENT PERSONAL DETAILS' },
    });
    expect(container.querySelector('.nwf-bar-num')?.textContent).toBe('1');
    expect(container.querySelector('.nwf-bar h2')?.textContent).toBe('CLIENT PERSONAL DETAILS');
  });

  it('puts Yes and No beside each service, two services to a row', () => {
    const { container } = draw({
      id: 'c',
      type: 'checkbox_table',
      data: { columns: ['Yes', 'No'], rows: ['Risk Planning', 'Tax Planning', 'Estate Planning'] },
    });
    const rows = rowsOf(container);
    expect(rows).toHaveLength(2);
    expect(cellText(rows[0], 'th')).toEqual(['Risk Planning', 'Tax Planning']);
    expect(rows[0].querySelectorAll('td .nwf-tick')).toHaveLength(4);
  });

  it('gives each signatory a row with a tall signature cell and the date beside it', () => {
    const { container } = draw({
      id: 's',
      type: 'signature',
      data: {
        showDate: true,
        signatories: [
          { label: 'Client Signature', key: 'client' },
          { label: 'Financial Adviser', key: 'adviser' },
        ],
      },
    });
    const rows = rowsOf(container);
    expect(rows).toHaveLength(2);
    expect(cellText(rows[1], 'th')).toEqual(['Financial Adviser', 'Date']);
    expect(rows[0].querySelector('td')?.className).toBe('nwf-tall');
  });

  it('asks a compliance question with Yes and No, and a row for the details', () => {
    const { container } = draw({
      id: 'q',
      type: 'compliance_question',
      data: {
        question: 'Is the client a Politically Exposed Person (PEP)?',
        showDetails: true,
        detailsLabel: 'If yes, provide details',
      },
    });
    const rows = rowsOf(container);
    expect(cellText(rows[0], 'th')).toEqual(['Is the client a Politically Exposed Person (PEP)?']);
    expect(cellText(rows[1], 'th')).toEqual(['If yes, provide details']);
  });

  it('prints nothing for fine print or a note that has no words', () => {
    expect(draw({ id: 'f', type: 'fine_print', data: { content: '' } }).container.textContent).toBe(
      '',
    );
    expect(
      draw({ id: 'n', type: 'instructional_callout', data: { text: '' } }).container.textContent,
    ).toBe('');
  });
});

describe('lists, clauses and grouped signatures', () => {
  const policies = {
    id: 'r',
    type: 'repeater',
    data: {
      title: 'Current Insurance Policies',
      variableName: 'policies',
      columns: [
        { header: 'Insurer', key: 'insurer' },
        { header: 'Cover', key: 'cover' },
      ],
      emptyMessage: 'No existing policies listed',
    },
  };

  it('lists one row per item under shaded headings', () => {
    const { container } = draw(policies, {
      policies: [
        { insurer: 'Old Mutual', cover: 'R 1 500 000' },
        { insurer: 'Discovery', cover: 'R 800 000' },
      ],
    });
    expect(container.querySelector('.nwf-bar h2')?.textContent).toBe('Current Insurance Policies');
    expect(cellText(container.querySelector('thead tr')!, 'th')).toEqual(['Insurer', 'Cover']);
    expect(rowsOf(container).map((row) => cellText(row, 'td'))).toEqual([
      ['Old Mutual', 'R 1 500 000'],
      ['Discovery', 'R 800 000'],
    ]);
  });

  it('leaves blank rows to write in when there is nothing listed yet', () => {
    const { container } = draw(policies);
    const rows = rowsOf(container);
    expect(rows).toHaveLength(3);
    expect(container.querySelector('tbody')?.textContent).toBe('');
  });

  it('leaves as many blank rows as the list asks for, within reason', () => {
    const rowsFor = (blankRows: unknown) =>
      rowsOf(draw({ ...policies, data: { ...policies.data, blankRows } }).container).length;
    expect(rowsFor(9)).toBe(9);
    expect(rowsFor('5')).toBe(5);
    expect(rowsFor(0)).toBe(1);
    expect(rowsFor(500)).toBe(20);
    expect(rowsFor('many')).toBe(3);
  });

  it('prints a clause without a placeholder number when it has none', () => {
    const { container } = draw(
      {
        id: 'k',
        type: 'smart_clause',
        data: { title: 'Fees', content: '<p>The fee is {{fee}}.</p>', variables: [] },
      },
      { fee: '1%' },
    );
    expect(container.querySelector('.nwf-clause-num')?.textContent).toBe('');
    expect(container.querySelector('.nwf-clause-title')?.textContent).toBe('Fees');
    expect(container.querySelector('.nwf-text')?.textContent).toBe('The fee is 1%.');
  });

  it('gives each signatory kept together a row with the date beside it', () => {
    const { container } = draw({
      id: 'n',
      type: 'non_breaking_signature',
      data: { signatories: [{ label: 'Client', key: 'client' }] },
    });
    expect(cellText(rowsOf(container)[0], 'th')).toEqual(['Client', 'Date']);
  });
});

describe('blocks on the page', () => {
  it('marks grids so that two in a row join into one table', () => {
    expect(formBlockClass('section_header')).toBe('nw-form-block section');
    expect(formBlockClass('field_grid')).toBe('nw-form-block is-grid');
    expect(formBlockClass('signature')).toBe('nw-form-block is-grid');
    expect(formBlockClass('text')).toBe('nw-form-block');
  });
});

describe('a conditional section', () => {
  const dependants = {
    id: 'c',
    type: 'container',
    data: {
      conditionVariable: 'hasChildren',
      conditionValue: 'true',
      conditionOperator: 'equals',
      blocks: [
        {
          id: 'd',
          type: 'field_grid',
          data: { columns: 2, fields: [{ label: 'Child', key: 'child' }] },
        },
      ],
    },
  };

  it('shows its contents on the builder page, and when it applies', () => {
    const { container } = draw(dependants, {}, true);
    expect(container.querySelector('.nwf-condition')?.textContent).toBe(
      'Shown when hasChildren is “true”',
    );
    expect(cellText(rowsOf(container)[0], 'th')).toEqual(['Child']);
  });

  it('prints only when the answers meet its condition', () => {
    expect(draw(dependants, { hasChildren: 'false' }).container.textContent).toBe('');
    const { container } = draw(dependants, { hasChildren: 'true' });
    expect(cellText(rowsOf(container)[0], 'th')).toEqual(['Child']);
    expect(container.querySelector('.nwf-condition')).toBeNull();
  });
});

/**
 * Every block the builder offers, as it starts, and a details grid whose
 * boxes are linked to answers (the design page marks them with a chip).
 */
const everyBlock = (): FormBlock[] => [
  ...Object.values(BLOCK_REGISTRY).map(
    (definition, i) =>
      ({
        id: `b${i}`,
        type: definition.type,
        data: structuredClone(definition.initialData),
      }) as FormBlock,
  ),
  consentDetails as FormBlock,
];

describe('the sheet styles', () => {
  it('style every class a block draws, on a form page and on a letter page', () => {
    const classes = new Set<string>();
    for (const block of everyBlock()) {
      for (const design of [false, true]) {
        const { container, unmount } = draw(block, {}, design);
        container
          .querySelectorAll('[class]')
          .forEach((element) =>
            element.classList.forEach((name) => name.startsWith('nwf-') && classes.add(name)),
          );
        unmount();
      }
    }
    expect(classes.size).toBeGreaterThan(15);
    expect(classes).toContain('nwf-chip');
    for (const name of classes) {
      expect(FORM_PAGE_CSS, name).toMatch(new RegExp(`\\.nw-form-page [^{]*\\.${name}\\b`));
      expect(LETTER_CSS, name).toMatch(new RegExp(`\\.letter-page [^{]*\\.${name}\\b`));
    }
  });
});

describe('a list in formatted text', () => {
  // The app's stylesheet takes the marks from every list, and fine print had none of its own.
  it.each(['nwf-text', 'nwf-fine'])('keeps its marks in %s', (style) => {
    const page = document.createElement('div');
    page.innerHTML = `<style>${FORM_PAGE_CSS}</style><div class="nw-form-page"><div class="${style}"><ul></ul><ol></ol></div></div>`;
    document.body.append(page);
    const marks = ['ul', 'ol'].map((list) =>
      getComputedStyle(page.querySelector(list)!).getPropertyValue('list-style'),
    );
    page.remove();
    expect(marks).toEqual(['disc', 'decimal']);
  });
});

describe('a new details grid', () => {
  it('never puts a question and its answer in the same cell', () => {
    for (const block of everyBlock()) {
      if (block.type !== 'field_grid') continue;
      const { container, unmount } = draw(block, {}, true);
      for (const answer of Array.from(container.querySelectorAll('td'))) {
        expect(answer.querySelector('th')).toBeNull();
      }
      expect(container.querySelectorAll('th').length).toBe(
        (block.data as { fields: unknown[] }).fields.length,
      );
      unmount();
    }
  });
});
