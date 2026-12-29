/**
 * ReviewPage — an application as a page: header, section rail, SYNC note,
 * Amend, and the decision bar (Approve / Reject disabled while amendments
 * are unsaved).
 *
 * applicationsApi is mocked (the amendment save is the only network call; it
 * never fires in a read-only review). ExternalProvidersSection is a pure-UI
 * child — no need to stub it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  asksBeforeClosing,
  renderInRouter,
  screen,
  fireEvent,
  within,
  cleanup,
  waitFor,
} from '@/test/utils';
import type { Application, ApplicationData } from '@/components/admin/modules/applications/types';

vi.mock('@/components/admin/modules/applications/api', () => ({
  applicationsApi: {
    updateApplicationData: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { applicationsApi } from '../../api';
import { toast } from 'sonner';
import { ReviewPage } from '../ReviewPage';

// ── Fixtures ─────────────────────────────────────────────────────────────────

function makeAppData(over: Partial<ApplicationData> = {}): ApplicationData {
  return {
    firstName: 'Jane',
    lastName: 'Smith',
    dateOfBirth: '1990-01-15',
    gender: 'Female',
    nationality: 'South African',
    emailAddress: 'jane@example.co.za',
    cellphoneNumber: '0821234567',
    residentialAddressLine1: '10 Maple Rd',
    residentialCity: 'Cape Town',
    residentialProvince: 'Western Cape',
    residentialCountry: 'South Africa',
    employmentStatus: 'employed',
    accountReasons: ['investments'],
    financialGoals: 'Grow wealth over 20 years.',
    termsAccepted: true,
    popiaConsent: true,
    disclosureAcknowledged: true,
    ...over,
  };
}

function makeApplication(
  status: Application['status'],
  dataOver: Partial<ApplicationData> = {},
): Application {
  return {
    id: 'app-1',
    user_id: 'user-1',
    status,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    application_data: makeAppData(dataOver),
    user_email: 'jane@example.co.za',
    user_name: 'Jane Smith',
  };
}

const noop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────────────

function renderPage(app: Application, over: Partial<React.ComponentProps<typeof ReviewPage>> = {}) {
  return renderInRouter(
    <ReviewPage
      application={app}
      onClose={noop}
      backLabel="Pending review"
      onApprove={noop}
      onDecline={noop}
      {...over}
    />,
  );
}

describe('ReviewPage', () => {
  it('is a page with the name, a section rail and the SYNC note', () => {
    renderPage(makeApplication('submitted'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: /Jane Smith/ })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Application sections' });
    for (const label of ['Personal information', 'Identification', 'Consent & agreements']) {
      expect(within(rail).getByRole('link', { name: label })).toBeTruthy();
    }
    expect(within(rail).getByRole('link', { name: /Profile field mapping/ })).toBeTruthy();
    expect(screen.getByText(/marks fields copied to the client profile on approval/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to pending review' })).toBeTruthy();
  });

  it('says whose application it is, its number, when it was sent and where it came from', () => {
    renderPage({
      ...makeApplication('submitted', { title: 'Mrs' }),
      application_number: 'APP-2026-0007',
      submitted_at: '2026-01-09T08:00:00.000Z',
      origin: 'admin_import',
    });
    expect(screen.getByRole('heading', { level: 1, name: /Mrs Jane Smith/ })).toBeTruthy();
    expect(screen.getByText('JS')).toBeTruthy();
    expect(screen.getByText(/^APP-2026-0007 .* Submitted 09 Jan 2026, .* Import$/)).toBeTruthy();
  });

  it('shows Approve and Reject for a pending application, and calls them', () => {
    const onApprove = vi.fn();
    const onDecline = vi.fn();
    const app = makeApplication('submitted');
    renderPage(app, { onApprove, onDecline });
    expect(
      screen.getByText(/Approving creates the client profile and gives Jane access/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onApprove).toHaveBeenCalledWith(app);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(onDecline).toHaveBeenCalledWith(app);
  });

  it('hides Approve and Reject for an approved application, or without permission', () => {
    renderPage(makeApplication('approved'));
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    cleanup();
    renderPage(makeApplication('submitted'), { canApprove: false });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('disables Approve / Reject while amendments are unsaved; Discard restores', () => {
    renderPage(makeApplication('submitted'));
    fireEvent.click(screen.getByRole('button', { name: 'Amend application' }));
    const firstName = screen.getAllByDisplayValue('Jane')[0];
    fireEvent.change(firstName, { target: { value: 'Janet' } });
    expect(screen.getByRole('button', { name: 'Approve' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Save (1)' })).toBeTruthy();
    expect(screen.getByText(/1 unsaved amendment/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('button', { name: 'Approve' }).hasAttribute('disabled')).toBe(false);
  });
});

// Approving sends the welcome email, with the link for a password, to the
// address of the account. Correcting it here changed the page and nothing else.
it('shows the address while amending, and where it is changed', () => {
  renderPage(makeApplication('submitted'));
  fireEvent.click(screen.getByRole('button', { name: 'Amend application' }));
  expect(screen.queryByDisplayValue('jane@example.co.za')).toBeNull();
  expect(screen.getByText('jane@example.co.za')).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Change it on the Security tab of the client' });
  expect(link.getAttribute('href')).toBe('/admin?module=clients&client=user-1&ctab=security');
});

it('names the address of the account where the application shows another one', () => {
  const application = makeApplication('submitted');
  renderPage(application);
  expect(screen.queryByText(/Signs in with/)).toBeNull();
  cleanup();
  renderPage({ ...application, user_email: 'own@example.co.za' });
  expect(screen.getByText('Signs in with own@example.co.za')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Amend application' }));
  expect(screen.getByText('Signs in with own@example.co.za')).toBeTruthy();
});

describe('leaving an application with amendments', () => {
  it('asks first, on every way out of the page, and not without any', () => {
    const onClose = vi.fn();
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    renderPage(makeApplication('submitted'), { onClose });
    press('Amend application');
    expect(asksBeforeClosing()).toBe(false);
    fireEvent.change(screen.getAllByDisplayValue('Jane')[0], { target: { value: 'Janet' } });
    expect(asksBeforeClosing()).toBe(true);
    for (const way of ['Back to pending review', 'Close']) {
      press(way);
      expect(screen.getByRole('alertdialog').textContent).toContain(
        'Your amendments are not saved',
      );
      press('Stay on Page');
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getAllByDisplayValue('Janet').length).toBeGreaterThan(0);

    press('Close');
    press('Discard Changes');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('an application whose answers are stored as codes', () => {
  const data = {
    gender: 'female',
    maritalStatus: 'married',
    maritalRegime: 'in_community',
    spouseFirstName: 'Sipho',
    preferredContactMethod: 'phone',
    residentialProvince: 'western-cape',
    employmentStatus: 'contract',
    employerName: 'Acme',
  };

  it('reads them in words, and shows the spouse and the employer', () => {
    renderPage(makeApplication('submitted', data));
    for (const words of [
      'Female',
      'Married',
      'In Community of Property',
      'Phone',
      'Contract Worker',
      'Acme',
    ]) {
      expect(screen.getAllByText(words).length, words).toBeGreaterThan(0);
    }
    expect(screen.getByText(/Western Cape/)).toBeTruthy();
    expect(screen.getByText(/Sipho/)).toBeTruthy();
  });

  it('offers them in the amendment form instead of an empty box', () => {
    renderPage(makeApplication('submitted', data));
    fireEvent.click(screen.getByRole('button', { name: 'Amend application' }));
    const shown = screen.getAllByRole('combobox').map((select) => select.textContent);
    for (const words of ['Female', 'Married', 'In Community of Property', 'Phone']) {
      expect(shown).toContain(words);
    }
    expect(shown).toContain('Western Cape');
    expect(shown).toContain('Contract Worker');
    expect(screen.getByDisplayValue('Sipho')).toBeTruthy();
  });
});

describe('provider amendments and review actions', () => {
  const change = (input: HTMLElement, value: string) =>
    fireEvent.change(input, { target: { value } });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  it('deduplicates provider names and retries only the edited fields without losing the draft', async () => {
    const updated = vi.fn();
    const save = vi.mocked(applicationsApi.updateApplicationData);
    save
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValueOnce({ success: true, amendments_count: 2 });
    renderPage(
      makeApplication('submitted', {
        externalProviders: ['old_mutual'],
        customProviders: ['Previous'],
      }),
      { onApplicationUpdated: updated },
    );
    expect(screen.getByText('Old Mutual')).toBeTruthy();
    click('Amend application');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Old Mutual' }));
    const filter = screen.getByPlaceholderText('Filter providers...');
    change(filter, 'not listed');
    expect(screen.getByText(/No providers match/)).toBeTruthy();
    change(filter, 'SANLAM');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sanlam' }));
    fireEvent.click(within(screen.getByText('Previous')).getByRole('button'));
    const input = screen.getByPlaceholderText('Type provider name...');
    change(input, '  Example Life ');
    fireEvent.keyDown(input, { key: 'Enter' });
    for (const duplicate of ['EXAMPLE LIFE', 'sanlam']) {
      change(input, duplicate);
      click('Add');
    }
    expect(screen.getByText(/2 providers selected/)).toBeTruthy();
    click('Save (2)');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Connection lost'));
    expect(updated).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(true);
    click('Save (2)');
    await waitFor(() => expect(updated).toHaveBeenCalledOnce());
    const expected = { externalProviders: ['sanlam'], customProviders: ['Example Life'] };
    expect(save).toHaveBeenLastCalledWith('app-1', expected, 'Admin amended 2 field(s)');
    expect(updated.mock.calls[0][0].application_data).toMatchObject({
      ...expected,
      firstName: 'Jane',
    });
  });

  it('navigates the section rail and toggles the field reference', () => {
    renderPage(
      makeApplication('draft', {
        existingProducts: ['None of the above', 'Investment'],
        existingProductProviders: { Investment: 'Example Life' },
      }),
    );
    expect(screen.getByText('Example Life')).toBeTruthy();
    expect(screen.queryByText('None of the above')).toBeNull();
    const link = screen.getByRole('link', { name: 'Contact information' });
    const target = document.getElementById('app-section-contact')!;
    target.scrollIntoView = vi.fn();
    fireEvent.click(link);
    expect(link.getAttribute('aria-current')).toBe('true');
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    document.getElementById('app-section-fieldmap')!.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByRole('link', { name: /Profile field mapping/ }));
    expect(screen.getAllByText('Client Profile Field').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText('Profile Field Mapping Reference'));
    expect(screen.queryByText('Client Profile Field')).toBeNull();
  });

  it.each(['Resend invite', 'Complete on behalf', 'Download PDF'])(
    'targets the current invitation for %s',
    async (name) => {
      const application = makeApplication('invited');
      const actions = {
        'Resend invite': vi.fn(),
        'Complete on behalf': vi.fn(),
        'Download PDF': vi.fn(),
      };
      renderPage(application, {
        onResendInvite: actions['Resend invite'],
        onCompleteOnBehalf: actions['Complete on behalf'],
        onDownloadPdf: actions['Download PDF'],
      });
      fireEvent.keyDown(screen.getByRole('button', { name: 'More application actions' }), {
        key: 'ArrowDown',
      });
      fireEvent.click(await screen.findByRole('menuitem', { name }));
      expect(actions[name as keyof typeof actions]).toHaveBeenCalledWith(application);
    },
  );

  it('does not offer to complete a submitted application, which refuses every save', async () => {
    renderPage(makeApplication('submitted'), { onCompleteOnBehalf: noop, onDownloadPdf: noop });
    expect(screen.getByRole('button', { name: 'Amend application' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More application actions' }), {
      key: 'ArrowDown',
    });
    expect(await screen.findByRole('menuitem', { name: 'Download PDF' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Complete on behalf' })).toBeNull();
  });
});
