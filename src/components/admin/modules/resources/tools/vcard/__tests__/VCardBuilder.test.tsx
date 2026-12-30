import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { COMPANY } from '@/config/companyFacts';
import { saveFile } from '@/utils/platform/saveFile';
import { copyToClipboard } from '@/utils/clipboard';
import VCardBuilder from '../VCardBuilder';

const staff = { id: 'a', firstName: 'Alex', lastName: 'Smith', email: 'alex@example.org' };
/** What the server says of the person who is signed in. */
let own: { permissions?: object; isLoading: boolean };
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: staff }) }));
vi.mock('../../../../personnel/shell', () => ({ useCurrentUserPermissions: () => own }));
vi.mock('@/utils/platform/saveFile', () => ({ saveFile: vi.fn() }));
vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn() }));

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const edit = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => {
  own = { permissions: { name: '', firstName: '', lastName: '' }, isLoading: false };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('vCard builder', () => {
  it('carries the name on the staff list, which the account does not follow', () => {
    own = { isLoading: true };
    const { rerender } = render(<VCardBuilder />);
    // Not known yet: no card in the old name, and none of the firm's instead.
    expect(screen.queryByText('Download .vcf')).toBeNull();

    own = {
      permissions: {
        name: 'Alexandra Jones-Smith',
        firstName: 'Alexandra',
        lastName: 'Jones-Smith',
      },
      isLoading: false,
    };
    rerender(<VCardBuilder />);
    expect(screen.getByLabelText('First name')).toHaveProperty('value', 'Alexandra');
    expect(screen.getByLabelText('Surname')).toHaveProperty('value', 'Jones-Smith');
    expect(screen.getByRole('img', { name: /QR code for Alexandra Jones-Smith/ })).toBeTruthy();
  });

  it('starts with a staff name, keeps private emails out and separates staff and firm edits', () => {
    render(<VCardBuilder />);
    expect(screen.getByDisplayValue('Alex')).toBeTruthy();
    expect(screen.queryByDisplayValue(staff.email)).toBeNull();
    edit('Mobile', '0821234567');
    click('Business');
    expect(screen.getByDisplayValue(COMPANY.email)).toBeTruthy();
    click('Copy details');
    const [details] = vi.mocked(copyToClipboard).mock.calls[0];
    expect(details).toContain(COMPANY.email);
    expect(details).not.toMatch(/Alex|821234567/);
    click('Staff member');
    expect(screen.getByDisplayValue('0821234567')).toBeTruthy();
    const preview = screen.getByRole('img', { name: /QR code for Alex Smith/ });
    click('Show QR code');
    expect(preview.style.visibility).toBe('hidden');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('img', { name: /QR code for Alex Smith/ })).toBeTruthy();
    click('Close');
    expect(preview.style.visibility).not.toBe('hidden');
    click('Download .vcf');
    expect(saveFile).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'text/vcard' }),
      'alex-smith.vcf',
    );
  });

  it('hides all exports when a contact becomes invalid and restores them after correction', () => {
    render(<VCardBuilder />);
    edit('Website', 'javascript:alert(1)');
    expect(screen.getByRole('alert').textContent).toContain('HTTPS');
    expect(screen.queryByRole('img', { name: /QR code/ })).toBeNull();
    expect(screen.queryByText('Download .vcf')).toBeNull();
    edit('Website', 'example.org');
    expect(screen.getByText('Download .vcf')).toBeTruthy();
  });

  it('keeps the file available when a long contact would make the QR too dense', () => {
    render(<VCardBuilder />);
    edit('First name', '華'.repeat(60));
    edit('Surname', '華'.repeat(60));
    expect(screen.queryByText('Show QR code')).toBeNull();
    expect(screen.getByText('Download .vcf')).toBeTruthy();
  });

  it('shares a file where supported and does nothing further on cancellation', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('Cancelled', 'AbortError'));
    vi.stubGlobal('navigator', { share, canShare: () => true });
    render(<VCardBuilder />);
    click('Share contact');
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].files[0].name).toBe('alex-smith.vcf');
    expect(saveFile).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explicitly offers text if the phone cannot share a contact file', () => {
    const share = vi.fn();
    vi.stubGlobal('navigator', { share, canShare: (data: ShareData) => !!data.text });
    render(<VCardBuilder />);
    click('Share as text');
    expect(share).toHaveBeenCalledWith({ text: expect.stringContaining('Alex Smith') });
  });
});
