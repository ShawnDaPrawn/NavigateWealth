import { beforeEach, expect, it, vi } from 'vitest';
import app from '../contact-form-routes.ts';
import { kvStore, request } from './helpers/contract-harness.ts';

const { admin, ack, create, limit } = vi.hoisted(() => ({
  admin: vi.fn(),
  ack: vi.fn(),
  create: vi.fn(),
  limit: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  sendContactFormAdminNotification: admin,
  sendContactFormAcknowledgment: ack,
}));
vi.mock('../public-form-rate-limit.ts', () => ({ checkPublicFormRateLimit: limit }));
vi.mock('../submissions-service.ts', () => ({ submissionsService: { create } }));
vi.mock('../contact-pdf-generator.ts', () => ({ generateContactPdf: () => 'attachment' }));

const person = {
  firstName: ' Kim ',
  lastName: 'Lee',
  email: 'Kim@example.org',
  phone: '0820000000',
};
const submit = (body: object) => request(app, '/submit', { auth: false, method: 'POST', body });

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  limit.mockResolvedValue({ allowed: true });
});

it('rejects invalid and rate-limited enquiries and discards honeypot contacts before delivery', async () => {
  expect((await submit({})).status).toBe(400);
  expect((await submit({ ...person, website: 'example.org' })).status).toBe(200);
  limit.mockResolvedValueOnce({ allowed: false });
  expect((await submit(person)).status).toBe(429);
  expect(kvStore.size).toBe(0);
  expect(admin).not.toHaveBeenCalled();
  expect(ack).not.toHaveBeenCalled();
});

it('links the inbox entry to the enquiry and tracks acknowledgement separately', async () => {
  admin.mockResolvedValue(true);
  ack.mockRejectedValue(new Error('mail failed'));
  const result = await (
    await submit({ ...person, service: 'Tax', clientType: 'individual', message: 'Call me' })
  ).json();
  expect(result.emailsSent).toEqual({ admin: true, acknowledgment: false });
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      submitterEmail: 'kim@example.org',
      submitterName: 'Kim Lee',
      payload: expect.objectContaining({ contactFormId: result.submissionId, service: 'Tax' }),
    }),
  );
  expect(admin).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Kim' }), 'attachment');
});

it('retains the original record on inbox and email failures', async () => {
  create.mockRejectedValue(new Error('inbox down'));
  admin.mockRejectedValue(new Error('mail unavailable'));
  ack.mockResolvedValue(false);
  const result = await (await submit(person)).json();
  expect(result.emailsSent).toEqual({ admin: false, acknowledgment: false });
  expect(kvStore.get('contact_form:' + result.submissionId)).toMatchObject({
    status: 'new',
    email: 'kim@example.org',
    service: '',
  });
});
