/**
 * Several forms as one download: the stack is drawn only once the forms built
 * here and every uploaded PDF's pages are, and it says so when one cannot be.
 */
import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/admin/modules/resources/components/DynamicFormRenderer', () => ({
  default: ({ formName }: { formName: string }) => <div>Form body: {formName}</div>,
}));

// Each uploaded form's sheets report what the test tells them to.
const sheets = vi.hoisted(() => new Map<string, (state: string) => void>());
vi.mock('@/components/admin/modules/resources/components/library/UploadedSheets', () => ({
  default: function Sheets({
    form,
    onStateChange,
  }: {
    form: { id: string; name: string };
    onStateChange?: (id: string, state: string) => void;
  }) {
    sheets.set(form.id, (state) => onStateChange?.(form.id, state));
    return <div>Sheets: {form.name}</div>;
  },
}));

import { FormPages } from '../FormPages';

const built = { id: 'f1', name: 'Client consent form', renderer: 'dynamic', blocks: [] };
const upload = (id: string, name: string) => ({ id, name, renderer: 'uploaded' });

describe('FormPages', () => {
  it('is drawn once the built forms are, when none is uploaded', async () => {
    const states: string[] = [];
    render(<FormPages forms={[built] as never} data={{}} onStateChange={(s) => states.push(s)} />);
    expect(await screen.findByText('Form body: Client consent form')).toBeTruthy();
    await waitFor(() => expect(states.at(-1)).toBe('drawn'));
  });

  it('waits for every uploaded PDF, and fails when one cannot be drawn', async () => {
    const states: string[] = [];
    const forms = [built, upload('u1', 'Allan Gray application'), upload('u2', 'Discovery')];
    render(<FormPages forms={forms as never} data={{}} onStateChange={(s) => states.push(s)} />);
    expect(await screen.findByText('Sheets: Discovery')).toBeTruthy();
    expect(states.at(-1)).toBe('drawing');

    act(() => sheets.get('u1')?.('drawn'));
    expect(states.at(-1)).toBe('drawing');
    act(() => sheets.get('u2')?.('drawn'));
    await waitFor(() => expect(states.at(-1)).toBe('drawn'));

    // Filling for another client draws one again: not ready until it is.
    act(() => sheets.get('u2')?.('drawing'));
    expect(states.at(-1)).toBe('drawing');
    act(() => sheets.get('u1')?.('failed'));
    expect(states.at(-1)).toBe('failed');
  });
});
