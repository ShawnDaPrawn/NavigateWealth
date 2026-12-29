import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MessageRenderer } from '../MessageRenderer';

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
