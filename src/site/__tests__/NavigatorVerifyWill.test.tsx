/**
 * The verification page and a will: checked by the code printed on its
 * pages, and by its file when the file is no signed document. What each
 * result claims, and what it says it does not show.
 *
 * Run: npx vitest run src/site/__tests__/NavigatorVerifyWill.test.tsx
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('../design', () => ({ SITE_DESIGN: 'navigator', resolveSiteDesign: () => 'navigator' }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../utils/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/api/client')>()),
  api,
}));
const wills = vi.hoisted(() => ({ verifyWill: vi.fn() }));
vi.mock('../../utils/wills/verifyWill', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/wills/verifyWill')>()),
  verifyWill: wills.verifyWill,
}));

const styles = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../styles/verify-document.css'),
  'utf8',
);

const { WillVerifyError } = await import('../../utils/wills/verifyWill');
const { VerifyDocumentPage } = await import('../../components/pages/VerifyDocumentPage');

const WILL = {
  code: 'NW-7K3M-Q9TD-X2HP',
  testator: 'Ṋdivhuwo Ṱhalukanyo Mudau',
  issuedAt: '2026-12-12T08:00:00.000Z',
  pages: 3,
};
const ISSUED = new Date(WILL.issuedAt).toLocaleDateString('en-ZA', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const NOT_SHOWN =
  'It does not show that the will has been signed, or that it is the person’s latest will.';
const NOT_FOUND =
  'No matching document found. The file may have been modified after signing, or it was not signed through this platform.';

const PDF_BYTES = '%PDF-1.7 last will';
const PDF_HASH = createHash('sha256').update(PDF_BYTES).digest('hex');

async function renderPage() {
  render(
    <MemoryRouter initialEntries={['/verify']}>
      <VerifyDocumentPage />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1 });
}

const codeInput = () => screen.getByLabelText('Verification code') as HTMLInputElement;

async function check(typed: string) {
  fireEvent.change(codeInput(), { target: { value: typed } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Check Code' }));
  });
}

async function upload() {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([PDF_BYTES], 'last-will-NW-7K3M-Q9TD-X2HP.pdf', {
    type: 'application/pdf',
  });
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
}

const cells = (panel: HTMLElement) =>
  [...panel.querySelectorAll('.nwvd-cell')].map((cell) => cell.textContent);

beforeEach(() => {
  api.post.mockReset();
  wills.verifyWill.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('checking a will by its code', () => {
  it('offers the check under the upload card, and waits for a code', async () => {
    await renderPage();

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(['Upload Document', 'Check a Will by Its Code']);
    expect(codeInput().getAttribute('placeholder')).toBe('NW-XXXX-XXXX-XXXX');
    // The example code is kept on one line: broken at a hyphen it reads as two codes.
    const example = screen.getByText('NW-7K3M-Q9TD-X2HP');
    expect(example.className).toContain('nwvd-code-whole');
    expect(styles).toMatch(/\.nw-site \.nwvd-code-whole \{[^}]*white-space: nowrap;/);
    expect((screen.getByRole('button', { name: 'Check Code' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('keeps a code on one line wherever the page prints one', async () => {
    wills.verifyWill.mockResolvedValueOnce({ verified: false });
    await renderPage();

    await check('nw 0000 0000 0000');
    const unknown = await screen.findByText('NW-0000-0000-0000');
    expect(unknown.className).toContain('nwvd-code-whole');

    wills.verifyWill.mockResolvedValueOnce({ verified: true, matchedBy: 'code', will: WILL });
    fireEvent.click(screen.getByRole('button', { name: 'Try Another Code' }));
    await check(WILL.code);
    await screen.findByText('Will Issued');
    expect(screen.getByText(WILL.code).className).toContain('nwvd-code-whole');
  });

  it('sends the code as it is printed, however it was typed', async () => {
    wills.verifyWill.mockResolvedValue({ verified: true, matchedBy: 'code', will: WILL });
    await renderPage();

    await check(' nw 7k3m q9td x2hp ');

    expect(wills.verifyWill).toHaveBeenCalledTimes(1);
    expect(wills.verifyWill).toHaveBeenCalledWith({ code: WILL.code });
  });

  it('shows whose will it is, when it was issued and its pages, and what a code cannot show', async () => {
    wills.verifyWill.mockResolvedValue({ verified: true, matchedBy: 'code', will: WILL });
    await renderPage();

    await check(WILL.code);

    const title = await screen.findByText('Will Issued');
    const panel = title.closest('.nwvd-result') as HTMLElement;
    expect(screen.getByRole('heading', { level: 2, name: 'Will Check Result' })).toBeTruthy();
    expect(cells(panel)).toEqual([
      `Name on the will${WILL.testator}`,
      `Issued${ISSUED}`,
      'Pages3',
      `Verification code${WILL.code}`,
    ]);
    expect(
      within(panel).getByText(
        'A will with this code was issued through Navigate Wealth. Compare the details below with the document you hold.',
      ),
    ).toBeTruthy();
    expect(
      within(panel).getByText(
        `This checks the code only. To check that an electronic copy has not been changed, upload the PDF above. ${NOT_SHOWN}`,
      ),
    ).toBeTruthy();
    // A code is not a file: nothing here says the document is unchanged.
    expect(panel.textContent).not.toContain('Document Verified');
    expect(panel.textContent).not.toContain('Fingerprint');

    fireEvent.click(within(panel).getByRole('button', { name: 'Check Another Code' }));
    expect(codeInput().value).toBe('');
  });

  it('answers a code no will has, and names the code it looked for', async () => {
    wills.verifyWill.mockResolvedValue({ verified: false });
    await renderPage();

    await check('7K3M-Q9TD-X2HP');

    const title = await screen.findByText('No Will Found');
    const panel = title.closest('.nwvd-result') as HTMLElement;
    expect(panel.textContent).toContain(
      `No will issued through Navigate Wealth has the code ${WILL.code}.`,
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Try Another Code' }));
    expect(
      screen.getByRole('heading', { level: 2, name: 'Check a Will by Its Code' }),
    ).toBeTruthy();
  });

  it('answers what cannot be a code under the field, without a request', async () => {
    await renderPage();

    await check('NW-7K3M-Q9TD');

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(
      'That is not a verification code. A code is NW followed by three groups of four letters and numbers.',
    );
    expect(codeInput().getAttribute('aria-invalid')).toBe('true');
    expect(codeInput().getAttribute('aria-describedby')).toBe(alert.id);
    expect(wills.verifyWill).not.toHaveBeenCalled();

    // Typing again takes the message away.
    fireEvent.change(codeInput(), { target: { value: 'NW-7K3M-Q9TD-X' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('holds the button while the check is out', async () => {
    let finish: (value: unknown) => void = () => {};
    wills.verifyWill.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await renderPage();

    await check(WILL.code);

    const button = screen.getByRole('button', { name: 'Checking' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await act(async () => finish({ verified: false }));
    await screen.findByText('No Will Found');
  });

  it("shows the check's own message when it did not run, and starts again", async () => {
    wills.verifyWill.mockRejectedValueOnce(
      new WillVerifyError(
        'Too many checks from this connection. Please try again in 2 minutes.',
        'TOO_MANY_CHECKS',
      ),
    );
    await renderPage();

    await check(WILL.code);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'ErrorToo many checks from this connection. Please try again in 2 minutes.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(screen.getByRole('button', { name: 'Check Code' })).toBeTruthy();

    wills.verifyWill.mockRejectedValueOnce('boom');
    await check(WILL.code);
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'ErrorThe check could not be completed. Please try again.',
      ),
    );
  });
});

describe('checking a will by its file', () => {
  it('asks the will builder only when no signed document matches, with the same digest', async () => {
    api.post.mockResolvedValue({ verified: false, message: NOT_FOUND });
    wills.verifyWill.mockResolvedValue({ verified: true, matchedBy: 'file', will: WILL });
    await renderPage();

    await upload();

    await screen.findByText('Issued Will');
    expect(api.post).toHaveBeenCalledWith('/esign/verify-hash', { hash: PDF_HASH });
    expect(wills.verifyWill).toHaveBeenCalledTimes(1);
    expect(wills.verifyWill).toHaveBeenCalledWith({ hash: PDF_HASH });
  });

  it('says the file is the will that was issued, unchanged, and what that does not show', async () => {
    api.post.mockResolvedValue({ verified: false, message: NOT_FOUND });
    wills.verifyWill.mockResolvedValue({ verified: true, matchedBy: 'file', will: WILL });
    await renderPage();

    await upload();

    const badge = await screen.findByText('Issued Will');
    const panel = badge.closest('.nwvd-result') as HTMLElement;
    expect(within(panel).getByText('Document Verified')).toBeTruthy();
    expect(
      within(panel).getByText(
        'This file is a will issued through Navigate Wealth, and it has not been changed since it was issued.',
      ),
    ).toBeTruthy();
    expect(cells(panel)).toEqual([
      `Name on the will${WILL.testator}`,
      `Issued${ISSUED}`,
      'Pages3',
      `Verification code${WILL.code}`,
    ]);
    expect(within(panel).getByText(NOT_SHOWN)).toBeTruthy();
    expect(within(panel).getByText(PDF_HASH)).toBeTruthy();
    expect(screen.queryByText(NOT_FOUND)).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Verify Another Document' }));
    expect(screen.getByRole('heading', { level: 2, name: 'Upload Document' })).toBeTruthy();
  });

  it('does not ask about a file that is a signed document', async () => {
    api.post.mockResolvedValue({
      verified: true,
      matchType: 'signed',
      message: 'Document verified.',
    });
    await renderPage();

    await upload();

    await screen.findByText('Document Verified');
    expect(wills.verifyWill).not.toHaveBeenCalled();
    expect(screen.queryByText('Issued Will')).toBeNull();
  });

  it('says no document matches when the file is neither', async () => {
    api.post.mockResolvedValue({ verified: false, message: NOT_FOUND });
    wills.verifyWill.mockResolvedValue({ verified: false });
    await renderPage();

    await upload();

    await screen.findByText('Verification Failed');
    expect(screen.getByText(NOT_FOUND)).toBeTruthy();
  });

  it('does not call a file unverified when the will check could not run', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.post.mockResolvedValue({ verified: false, message: NOT_FOUND });
    wills.verifyWill.mockRejectedValue(
      new WillVerifyError(
        'Too many checks from this connection. Please try again in 1 minute.',
        'TOO_MANY_CHECKS',
      ),
    );
    await renderPage();

    await upload();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'ErrorToo many checks from this connection. Please try again in 1 minute.',
    );
    expect(screen.queryByText('Verification Failed')).toBeNull();
    vi.mocked(console.error).mockRestore();
  });
});
