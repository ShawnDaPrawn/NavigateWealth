/**
 * A table's hidden "Actions" label is absolutely positioned. Inside a scroll
 * box with no positioned ancestor of its own it escaped the box and widened
 * the page on a phone (a structure page scrolled 300px sideways at 390px).
 */
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithQueryClient } from '@/test/utils';
import { SchemaEditor } from '../SchemaEditor';
import { SchemaLivePreview } from '../SchemaLivePreview';

const fields = [{ id: 'a', name: 'Policy Number', type: 'text' as const, required: true }];

const scrollBox = (el: HTMLElement) => el.closest('.overflow-x-auto') as HTMLElement;

describe('structure tables on a phone', () => {
  it('keep the editor table inside its own scroll box', () => {
    renderWithQueryClient(
      <SchemaEditor
        currentFields={fields}
        updateFields={() => {}}
        selectedCategoryName="Pre-retirement"
        selectedCategoryId="retirement_pre"
        onSave={() => {}}
        saveSuccess={false}
        hasUnsavedChanges={false}
      />,
    );
    expect(scrollBox(screen.getByText('Actions')).className).toMatch(/\brelative\b/);
  });

  it('keep the preview table inside its own scroll box', () => {
    const { container } = renderWithQueryClient(
      <SchemaLivePreview currentFields={fields} selectedCategoryName="Pre-retirement" />,
    );
    expect(scrollBox(container.querySelector('table')!).className).toMatch(/\brelative\b/);
  });
});
