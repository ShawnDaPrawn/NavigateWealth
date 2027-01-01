// @vitest-environment node
/**
 * What an applicant and the firm read in their inbox when an application is
 * invited, decided or signed up for, and what the adviser is told when an email
 * did not go out. The services and the emails are real; the email provider, the
 * store and the sign-in service are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

const stub = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (name: string) => (name === 'NW_EMAIL_PROVIDER' ? undefined : 'test') },
  };
  return {
    auth: { getUserById: vi.fn(), createUser: vi.fn(), updateUserById: vi.fn() },
    setupLink: vi.fn(),
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-delivery-log.ts', () => ({ recordEmailDelivery: async () => undefined }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ auth: { admin: stub.auth } }) }));
vi.mock('../admin-client-onboarding-service.ts', () => ({
  AdminClientOnboardingService: { generatePasswordResetLink: stub.setupLink },
}));

import { approveApplication, declineApplication } from '../applications-service-decisions.ts';
import { inviteApplicant, resendInvite } from '../applications-service-invites.ts';
import { sendAdminSignupNotification } from '../email-senders-onboarding.ts';

const appId = '5b0c3f7e-8d4a-4c55-9a53-0d6e4c1f2a10';
const applicantId = '20000000-0000-4000-8000-000000000001';
const adviserId = '30000000-0000-4000-8000-000000000001';
const applicant = 'sam@example.com';
const application = {
  id: appId,
  user_id: applicantId,
  status: 'submitted',
  application_number: 'APP-2026-0042',
  application_data: { firstName: 'Sam', lastName: 'Example', emailAddress: applicant },
};
const invitation = { email: applicant, firstName: 'Sam', lastName: 'Example' };

const provider = vi.fn<typeof fetch>();
/** Everything the provider was handed for one address, as one text. */
const inbox = (address: string) =>
  provider.mock.calls
    .map(([, init]) => String(init?.body))
    .filter((body) => body.includes(`"${address}"`))
    .join('\n');
const stored = () => kvStore.get(`application:${appId}`) as Record<string, unknown>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', provider);
  provider.mockImplementation(async () => new Response(null, { status: 202 }));
  stub.auth.getUserById.mockResolvedValue({
    data: { user: { id: applicantId, email: applicant } },
    error: null,
  });
  stub.auth.createUser.mockResolvedValue({ data: { user: { id: applicantId } }, error: null });
  stub.setupLink.mockResolvedValue('https://example.com/setup');
  kvStore.clear();
  kvStore.set(`application:${appId}`, application);
});

describe('a decision on an application', () => {
  it('quotes the number the applicant was given when it is approved', async () => {
    await approveApplication(appId, adviserId);
    expect(inbox(applicant)).toContain('APP-2026-0042');
    expect(inbox(applicant)).not.toContain(appId);
  });

  it('quotes the same number, and the reason, when it is declined', async () => {
    await declineApplication(appId, adviserId, 'Proof of address missing');
    expect(inbox(applicant)).toContain('APP-2026-0042');
    expect(inbox(applicant)).toContain('Proof of address missing');
    expect(inbox(applicant)).not.toContain(appId);
  });

  it('tells the firm who approved it by name', async () => {
    kvStore.set(`personnel:profile:${adviserId}`, { firstName: 'Thandi', lastName: 'Adviser' });
    await approveApplication(appId, adviserId);
    const firm = inbox('info@navigatewealth.co');
    expect(firm).toContain('Approved By: Thandi Adviser');
    expect(firm).toContain('Application Approved: APP-2026-0042');
    expect(firm).not.toContain(adviserId);
  });
});

describe('an invitation to apply', () => {
  const waiting = () =>
    kvStore.set(`application:${appId}`, { ...application, status: 'invited' }) && undefined;

  it('reaches the applicant with their link and says so', async () => {
    const result = await inviteApplicant(invitation, adviserId);
    expect(result).toMatchObject({ success: true, emailSent: true });
    expect(inbox(applicant)).toContain('https://example.com/setup');
    expect(inbox(applicant)).toContain('Dear Sam Example');
  });

  it.each([
    [
      'the provider refuses it',
      () => provider.mockResolvedValue(new Response('no', { status: 403 })),
    ],
    ['the provider cannot be reached', () => provider.mockRejectedValue(new Error('offline'))],
    ['no setup link could be made', () => stub.setupLink.mockResolvedValue(null)],
    [
      'the email is switched off',
      () => kvStore.set('email_template:application_invite', { enabled: false }),
    ],
  ])('is not reported as sent when %s', async (_reason, fail) => {
    fail();
    // The applicant is on the list either way, so the adviser can send it again.
    const first = await inviteApplicant(invitation, adviserId);
    expect(first).toMatchObject({ success: true, emailSent: false });
    expect(kvStore.get(`application:${first.applicationId}`)).toMatchObject({ status: 'invited' });

    waiting();
    const again = await resendInvite(appId, adviserId);
    expect(again).toEqual({ success: false, error: expect.any(String) });
    expect(stored()).not.toHaveProperty('last_invite_resent_at');
  });

  it('records who sent it again once it is on its way', async () => {
    waiting();
    expect(await resendInvite(appId, adviserId)).toEqual({ success: true });
    expect(stored()).toMatchObject({
      status: 'invited',
      last_invite_resent_by: adviserId,
      last_invite_resent_at: expect.any(String),
    });
  });

  it('keeps what the client filled in while it was sent again', async () => {
    waiting();
    const begun = { ...application, status: 'in_progress', updated_at: '2026-12-01T08:00:00.000Z' };
    provider.mockImplementation(async () => {
      kvStore.set(`application:${appId}`, begun);
      return new Response(null, { status: 202 });
    });
    expect(await resendInvite(appId, adviserId)).toEqual({ success: true });
    expect(stored()).toMatchObject({
      status: 'in_progress',
      last_invite_resent_by: adviserId,
    });
  });
});

it('tells the firm when somebody signed up in South African time', async () => {
  await sendAdminSignupNotification({
    userEmail: applicant,
    userName: 'Sam Example',
    timestamp: '2026-12-01T22:30:00.000Z',
  });
  const firm = inbox('info@navigatewealth.co');
  expect(firm).toMatch(/Signup Time: 2026[/-]12[/-]02,? 00:30/);
  expect(firm).not.toContain('22:30');
});
