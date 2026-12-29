/**
 * The list of placed fields named them and nothing more: to select a field one
 * had to find it on its page with the mouse.
 */
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { EsignField, SignerFormData } from '../../../types';
import { FieldPalette } from '../../FieldPalette';
import { DocumentTabs } from '../DocumentTabs';
import { scrollToField } from '../placeInView';

const signer: SignerFormData = {
  recipientKey: 'r1',
  name: 'Sam Example',
  email: 'sam@example.invalid',
  role: 'Signer',
  order: 1,
  otpRequired: false,
};
const field = {
  id: 'f1',
  type: 'signature',
  signer_id: 'r1',
  page: 3,
  required: true,
  metadata: { label: 'Signature of the client' },
} as unknown as EsignField;

describe('the list of placed fields', () => {
  it('opens with the keyboard, and its entries select their field', () => {
    const onSelectField = vi.fn();
    const onDeleteField = vi.fn();
    render(
      <FieldPalette
        signers={[signer]}
        fields={[field]}
        onAddField={vi.fn()}
        onUpdateField={vi.fn()}
        onDeleteField={onDeleteField}
        onSelectField={onSelectField}
        selectedSignerId="r1"
      />,
    );
    const list = screen.getByRole('button', { name: /^Placed Fields/ });
    expect(list.getAttribute('aria-expanded')).toBe('false');
    // Enter on a button is a click, and the click opens the box it stands in.
    fireEvent.click(list);
    expect(list.getAttribute('aria-expanded')).toBe('true');
    const palette = screen.getByRole('button', { name: 'Field Palette' });
    expect(palette.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: /^Signature of the client.*Page 3/ }));
    expect(onSelectField).toHaveBeenCalledWith(field);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Signature of the client' }));
    expect(onDeleteField).toHaveBeenCalledWith('f1');
    expect(onSelectField).toHaveBeenCalledOnce();
  });
});

describe('bringing a field into view', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  const canvasWith = (...ids: string[]) => {
    const canvas = document.createElement('div');
    const add = (id: string) => {
      const overlay = document.createElement('div');
      overlay.dataset.fieldOverlay = id;
      overlay.scrollIntoView = vi.fn();
      canvas.append(overlay);
      return overlay;
    };
    document.body.append(canvas);
    return { canvas, add, overlays: ids.map(add) };
  };

  it('scrolls to that field and to no other', () => {
    const { canvas, overlays } = canvasWith('a', 'b');
    scrollToField(canvas, 'b');
    expect(overlays[1].scrollIntoView).toHaveBeenCalledOnce();
    expect(overlays[0].scrollIntoView).not.toHaveBeenCalled();
    scrollToField(null, 'b');
  });

  it('waits for the document of the field, but not for ever', () => {
    vi.useFakeTimers();
    const { canvas, add } = canvasWith();
    scrollToField(canvas, 'late');
    vi.advanceTimersByTime(1000);
    const late = add('late');
    vi.advanceTimersByTime(200);
    expect(late.scrollIntoView).toHaveBeenCalledOnce();

    scrollToField(canvas, 'deleted');
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
    // The studio was closed meanwhile.
    scrollToField(canvas, 'deleted');
    canvas.remove();
    vi.advanceTimersByTime(200);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the documents of an envelope', () => {
  const documents = ['one', 'two'].map((id) => ({
    document_id: id,
    display_name: `Contract ${id}`,
    original_filename: `${id}.pdf`,
  })) as React.ComponentProps<typeof DocumentTabs>['documents'];
  const act = () => ({ onOpen: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn() });
  const show = (props: Partial<React.ComponentProps<typeof DocumentTabs>> = {}) => {
    const did = act();
    render(
      <DocumentTabs
        documents={documents}
        activeId="two"
        fieldCounts={{ one: 4 }}
        isDraft
        loading={false}
        adding={false}
        inputRef={createRef<HTMLInputElement>() as React.RefObject<HTMLInputElement>}
        {...did}
        {...props}
      />,
    );
    return did;
  };

  it('says which one is open, and opens, adds and takes one out', () => {
    const { onOpen, onAdd, onRemove } = show();
    const tab = (name: string | RegExp) => screen.getByRole('button', { name });
    expect(tab('Contract two').getAttribute('aria-current')).toBe('true');
    expect(tab(/^Contract one/).hasAttribute('aria-current')).toBe(false);
    fireEvent.click(tab(/^Contract one/));
    expect(onOpen).toHaveBeenCalledWith('one');
    fireEvent.click(tab('Remove Contract one'));
    expect(onRemove).toHaveBeenCalledWith('one');
    const file = new File(['x'], 'three.pdf', { type: 'application/pdf' });
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.change(input, { target: { files: [] } });
    expect(onAdd.mock.calls).toEqual([[file]]);
  });

  it('keeps the last document, and all of them once the envelope is sent', () => {
    show({ documents: documents.slice(1) });
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add document' })).toBeTruthy();
    show({ isDraft: false });
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Add document' })).toHaveLength(1);
  });
});
