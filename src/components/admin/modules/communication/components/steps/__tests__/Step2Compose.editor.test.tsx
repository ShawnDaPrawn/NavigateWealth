/**
 * The message box with the real Quill editor in it.
 *
 * The composer used to sanitise the editor's HTML on every change and hand the
 * result back as its value. Quill writes an apostrophe as `&#39;`, a quote as
 * `&quot;` and a link with a `target`; DOMPurify writes all three differently.
 * So the editor saw a new value, reset itself, reported a change, and the page
 * looped until it froze. Any message with an apostrophe in it did this.
 */
import { useState } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Quill } from 'react-quill-new';
import type { CommunicationDraft } from '../../../types';

const { uploadFile } = vi.hoisted(() => ({ uploadFile: vi.fn() }));
vi.mock('../../../api', () => ({ communicationApi: { uploadFile } }));

import { Step2Compose } from '../Step2Compose';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A loop is stopped here, so a regression fails instead of hanging the run. */
const MAX_UPDATES = 20;

function renderComposer() {
  const seen = { updates: 0, bodyHtml: '' };
  function Host() {
    const [draft, setDraft] = useState<CommunicationDraft>({
      step: 2,
      channel: 'email',
      recipientType: 'single',
      selectedRecipients: [],
      subject: 'Year end',
      bodyHtml: '',
      attachments: [],
      scheduling: { type: 'immediate' },
    });
    seen.bodyHtml = draft.bodyHtml;
    return (
      <Step2Compose
        draft={draft}
        updateDraft={(updates) => {
          seen.updates += 1;
          if (seen.updates <= MAX_UPDATES) setDraft((prev) => ({ ...prev, ...updates }));
        }}
        onNext={vi.fn()}
        onBack={vi.fn()}
      />
    );
  }
  const { container } = render(<Host />);
  const editor = Quill.find(container.querySelector('.ql-container')!) as Quill;
  return { editor, seen };
}

describe('Step2Compose with the real editor', () => {
  it.each([
    ['an apostrophe', "It's year end", {}],
    ['a quotation mark', 'The "new" plan', {}],
    ['a link', 'Our website', { link: 'https://www.navigatewealth.co' }],
  ])('takes %s without looping', async (_name, text, formats) => {
    const { editor, seen } = renderComposer();
    await act(async () => {
      editor.insertText(0, text, formats, 'user');
    });
    expect(seen.updates).toBe(1);
    expect(editor.getText().trim()).toBe(text);
    expect(new DOMParser().parseFromString(seen.bodyHtml, 'text/html').body.textContent).toBe(text);
  });

  it('puts an image in as a link to the stored file, and holds Continue meanwhile', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 800, height: 600, close: vi.fn() })),
    );
    let finish = (_: { url: string }) => {};
    uploadFile.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { editor, seen } = renderComposer();
    const next = () =>
      screen.getByRole('button', { name: /Continue to review/ }) as HTMLButtonElement;

    await act(async () => {
      const uploader = editor.getModule('uploader') as {
        upload: (range: { index: number; length: number }, files: File[]) => void;
      };
      uploader.upload({ index: 0, length: 0 }, [new File(['x'], 'a.png', { type: 'image/png' })]);
    });
    expect(next().disabled).toBe(true);

    await act(async () => finish({ url: 'https://storage.example/a.png' }));
    await waitFor(() => expect(next().disabled).toBe(false));
    expect(seen.bodyHtml).toContain('src="https://storage.example/a.png"');
    expect(seen.bodyHtml).toContain('width="560"');
    expect(seen.bodyHtml).not.toContain('data:');
  });
});
