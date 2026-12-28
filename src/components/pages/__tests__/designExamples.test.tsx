import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SectionsTab } from '../design-system/SectionsTab';
import { PatternsTab } from '../design-system/PatternsTab';
import { TypographyTab } from '../design-system/TypographyTab';
import { buildComponents } from '../design-system/componentsCatalog';
import { DownloadCodebaseTab } from '@/components/features/codebase/DownloadCodebaseTab';

it('filters the layout gallery by section name', () => {
  render(<SectionsTab />);
  fireEvent.change(screen.getByPlaceholderText('Search sections...'), {
    target: { value: 'navy' },
  });
  expect(screen.getByText('Dark Navy Section (Standard Dark)')).toBeTruthy();
  expect(screen.queryByText('White Section')).toBeNull();
});

it('limits pattern previews to form examples', () => {
  render(<PatternsTab />);
  fireEvent.click(screen.getByRole('button', { name: /^Forms/ }));
  expect(screen.getByText('Form Validation')).toBeTruthy();
  expect(screen.queryByText('Stat Card')).toBeNull();
});

it('reveals the source for the headline example', () => {
  render(<TypographyTab />);
  fireEvent.click(screen.getAllByText('Code')[0]);
  expect(screen.getByText(/<h1 className/).textContent).toContain('Your Wealth');
});

it('opens the confirmation dialog from the interactive catalog example', () => {
  const example = buildComponents().find((item) => item.id === 'dialog-modal');
  render(<>{example?.component}</>);
  fireEvent.click(screen.getByText('Open Dialog'));
  expect(screen.getByRole('dialog').textContent).toContain('Confirm Action');
});

it('offers individual design tokens as well as a complete ZIP', () => {
  render(<DownloadCodebaseTab />);
  for (const text of ['Design Tokens', 'CSS / JSON', 'Full Codebase', 'ZIP'])
    expect(screen.getByText(text)).toBeTruthy();
});
