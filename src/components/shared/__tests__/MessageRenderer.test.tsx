import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MessageRenderer } from '../MessageRenderer';
import { BASE_PDF_CSS } from '../pdf';

it('keeps interview instructions in order and displays pasted tags as text', () => {
  const content = [
    '# Estate plan',
    '## Documents',
    '- **Will**',
    '- Trust deed',
    '',
    '### Next steps',
    '1. Choose an executor',
    '2. Review the draft',
    '#### Notes',
    '<b>Private</b>',
  ].join('\n');
  const { container } = render(<MessageRenderer content={content} />);
  for (const title of ['Estate plan', 'Documents', 'Next steps', 'Notes'])
    expect(screen.getByText(title)).toBeTruthy();
  expect(screen.getAllByRole('list').map((x) => x.tagName)).toEqual(['UL', 'OL']);
  expect(screen.getAllByRole('listitem').map((x) => x.textContent)).toEqual([
    'Will',
    'Trust deed',
    'Choose an executor',
    'Review the draft',
  ]);
  expect(screen.getByText('<b>Private</b>')).toBeTruthy();
  expect(container.querySelector('b')).toBeNull();
});

it('goes on counting when a paragraph stands between the points of a list', () => {
  render(
    <MessageRenderer
      content={'1. Executor\n\nLerato is the executor.\n\n2. Heirs\n3. Guardians\n\nNobody yet.'}
    />,
  );
  const lists = screen.getAllByRole<HTMLOListElement>('list');
  expect(lists.map((list) => [list.start, list.children.length])).toEqual([
    [1, 1],
    [2, 2],
  ]);
});

/**
 * Vasco writes an article's name in italics, and the website showed it with its
 * asterisks: "Navigate Wealth's article *Before you put it in a trust* explains".
 */
it('draws *italics* beside bold text, and in a list', () => {
  const { container } = render(
    <MessageRenderer
      content={[
        '**Next:** see *Gap cover is paying out. Is that part of the problem?*.',
        '- *Two years of two-pot*',
      ].join('\n')}
    />,
  );
  expect([...container.querySelectorAll('em')].map((x) => x.textContent)).toEqual([
    'Gap cover is paying out. Is that part of the problem?',
    'Two years of two-pot',
  ]);
  expect(container.querySelector('strong')?.textContent).toBe('Next:');
  expect(container.textContent).not.toContain('*');
});

it.each([
  'R500 000* a year or R36 000* a month',
  'R1m*/R2m* applies',
  '3 * 4 * 5 and 3*4*5',
  '*A note that never closes',
  '**Bold that is still arriving*',
])('leaves an ordinary asterisk alone: %s', (content) => {
  const { container } = render(<MessageRenderer content={content} />);
  expect(container.querySelector('em')).toBeNull();
  expect(container.textContent).toBe(content);
});

it.each(['user', 'assistant'] as const)(
  'preserves zero amounts and marks missing values in a %s table',
  (role) => {
    const content = JSON.stringify([{ asset: 'Cash', balance: 0 }, { asset: 'Property' }]);
    render(<MessageRenderer content={content} role={role} />);
    expect(screen.getAllByRole('columnheader').map((x) => x.textContent)).toEqual([
      'asset',
      'balance',
    ]);
    expect(screen.getAllByRole('cell').map((x) => x.textContent)).toEqual([
      'Cash',
      '0',
      'Property',
      '-',
    ]);
  },
);

it("draws the small table Vasco's own rules ask for", () => {
  // It stood there as "| Fund | Share |" and "| --- | ---: |".
  const { container } = render(
    <MessageRenderer
      content={[
        'Your split:',
        '',
        '| Fund | Share |',
        '| --- | ---: |',
        '| **Made-up Balanced** | 60% |',
        '| Made-up Income<br>(offshore) | 40% |',
        '',
        'It adds up to 100%.',
      ].join('\n')}
    />,
  );
  expect(screen.getAllByRole('columnheader').map((x) => x.textContent)).toEqual(['Fund', 'Share']);
  expect(screen.getAllByRole('cell').map((x) => x.textContent)).toEqual([
    'Made-up Balanced',
    '60%',
    'Made-up Income(offshore)',
    '40%',
  ]);
  expect(container.querySelector('td strong')?.textContent).toBe('Made-up Balanced');
  expect(container.textContent).not.toContain('|');
});

it('breaks the lines of a long cell, and keeps a short one whole', () => {
  // Every cell stood on one line: a sentence pushed the table far to the side.
  render(
    <MessageRenderer
      content={
        '| Fund | Why |\n|---|---|\n| Income | It carries the growth he needs over seven years |'
      }
    />,
  );
  const [fund, why] = screen.getAllByRole('cell').map((cell) => cell.className);
  expect(fund).toMatch(/whitespace-nowrap/);
  expect(why).toMatch(/whitespace-normal/);
  expect(why).not.toMatch(/whitespace-nowrap/);
});

it('keeps its headings and its number columns in a printed document', () => {
  // The sheet resets every p, and aligns every table's head to the left.
  const { container } = render(
    <div className="pdf-preview-container">
      <style>{BASE_PDF_CSS}</style>
      <MessageRenderer
        content={'## 3. BEQUESTS\n\n| Heir | Share |\n|---|---:|\n| Lerato | 100% |'}
      />
    </div>,
  );
  expect(container.querySelector('p, h1, h2, h3, h4')).toBeNull();
  expect(getComputedStyle(screen.getByRole('columnheader', { name: 'Share' })).textAlign).toBe(
    'right',
  );
});

it.each([
  'Signature of testator: ____________________',
  'Signed at __________ on this ____ day of __________ 2026.',
  'Date: __/__/____',
  '______________________________',
])('keeps a line to write on: %s', (content) => {
  // The underscores were read as the signs around bold text, and swallowed.
  const { container } = render(<MessageRenderer content={content} />);
  expect(container.querySelector('strong')).toBeNull();
  expect(container.textContent).toBe(content);
});

it('keeps a sentence with a link or a bracket in one piece, and makes no link of it', () => {
  const { container } = render(
    <MessageRenderer
      content={
        'See [our article](https://www.navigatewealth.co/resources) and [the contact page](/contact) [1].'
      }
    />,
  );
  expect(container.querySelector('a')).toBeNull();
  expect(container.querySelectorAll('.message-content > *')).toHaveLength(1);
  expect(container.textContent).toBe(
    'See our article (https://www.navigatewealth.co/resources) and the contact page [1].',
  );
});

it('draws boxes to tick, and the points under a point', () => {
  const { container } = render(
    <MessageRenderer
      content={[
        '- [ ] Sign in the presence of two witnesses',
        '- [x] Print the will',
        '',
        '1. Executor',
        '   - Lerato',
        '   - A bank',
        '2. Heirs',
        '',
        '---',
        '> **Note:** keep the original.',
      ].join('\n')}
    />,
  );
  expect(container.textContent).not.toMatch(/\[|\]|---|>/);
  expect(
    screen
      .getAllByRole('listitem')
      .slice(0, 2)
      .map((x) => x.textContent),
  ).toEqual(['☐ Sign in the presence of two witnesses', '☑ Print the will']);
  const [, numbered, nested] = screen.getAllByRole('list');
  expect([numbered.tagName, numbered.children.length]).toEqual(['OL', 2]);
  expect(nested.parentElement?.textContent).toBe('ExecutorLeratoA bank');
  expect(container.querySelector('hr')).toBeTruthy();
  expect(container.querySelector('blockquote strong')?.textContent).toBe('Note:');
});
