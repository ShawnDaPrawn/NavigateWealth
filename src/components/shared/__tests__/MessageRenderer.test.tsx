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
