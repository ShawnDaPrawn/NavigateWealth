/**
 * The upload dialog asks three things: which library, which files, and
 * whether Vasco uses them straight away.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LibraryUploadDialog } from '../LibraryUploadDialog';
import { LIBRARY_UPLOAD_MAX_FILES } from '../../constants';

const md = (name: string) => new File(['# Title\n\nText.'], name, { type: 'text/markdown' });

function open(
  over: Partial<
    Pick<
      React.ComponentProps<typeof LibraryUploadDialog>,
      'initialLibrary' | 'isUploading' | 'progress'
    >
  > = {},
) {
  const props = { onClose: vi.fn(), onUpload: vi.fn() };
  render(
    <LibraryUploadDialog
      open
      initialLibrary="general"
      isUploading={false}
      progress={null}
      {...over}
      {...props}
    />,
  );
  return props;
}

const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText('Markdown files'), { target: { files } });

describe('LibraryUploadDialog', () => {
  it('names the three libraries with who each reaches', () => {
    open();
    expect(screen.getByRole('radio', { name: /^General/ }).textContent).toContain(
      'Website, client portal and team',
    );
    expect(screen.getByRole('radio', { name: /^Advanced/ }).textContent).toContain(
      'Client portal and team',
    );
    expect(screen.getByRole('radio', { name: /^Team only/ })).toBeDefined();
  });

  it('will not upload until a file is chosen', () => {
    const props = open();
    const button = screen.getByRole('button', { name: 'Upload' });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(button);
    expect(props.onUpload).not.toHaveBeenCalled();
  });

  it('uploads the chosen files to the chosen library, live by default', () => {
    const props = open();
    const first = md('one.md');
    const second = md('two.md');
    choose(first, second);
    fireEvent.click(screen.getByRole('radio', { name: /^Team only/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload 2 files to Team only' }));

    expect(props.onUpload).toHaveBeenCalledWith({
      files: [first, second],
      library: 'team',
      status: 'active',
    });
  });

  it('saves drafts when "use it straight away" is switched off, and says what that means', () => {
    const props = open();
    choose(md('one.md'));
    fireEvent.click(screen.getByRole('switch', { name: 'Use it straight away' }));
    expect(
      screen.getByText(/Nothing reaches Vasco until you switch each one to Live/),
    ).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Upload 1 file to General' }));
    expect(props.onUpload.mock.calls[0][0]).toMatchObject({ status: 'draft' });
  });

  it('turns away anything that is not Markdown or text, keeping the rest', () => {
    open();
    choose(md('keep.md'), new File(['%PDF'], 'handbook.pdf', { type: 'application/pdf' }));
    expect(screen.getByRole('alert').textContent).toContain('Only Markdown');
    expect(screen.getByText('keep.md')).toBeDefined();
    expect(screen.queryByText('handbook.pdf')).toBeNull();
  });

  it('does not list the same file twice, and lets one be removed', () => {
    open();
    choose(md('one.md'), md('two.md'));
    choose(md('one.md'));
    expect(screen.getAllByText('one.md')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remove one.md' }));
    expect(screen.queryByText('one.md')).toBeNull();
    expect(screen.getByRole('button', { name: 'Upload 1 file to General' })).toBeDefined();
  });

  it('caps one upload and says so', () => {
    open();
    choose(...Array.from({ length: LIBRARY_UPLOAD_MAX_FILES + 3 }, (_, i) => md(`f${i}.md`)));
    expect(screen.getByRole('alert').textContent).toContain(
      `Upload up to ${LIBRARY_UPLOAD_MAX_FILES} files at a time`,
    );
    expect(screen.getByRole('list', { name: 'Files to upload' }).children).toHaveLength(
      LIBRARY_UPLOAD_MAX_FILES,
    );
  });

  it('shows how far it has got and locks the controls while saving', () => {
    open({ isUploading: true, progress: { done: 1, total: 3 } });
    expect(screen.getByRole('button', { name: 'Saving 2 of 3…' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true);
  });

  it('starts on the library the Knowledge tab was showing', () => {
    open({ initialLibrary: 'advanced' });
    expect(screen.getByRole('radio', { name: /^Advanced/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });
});
