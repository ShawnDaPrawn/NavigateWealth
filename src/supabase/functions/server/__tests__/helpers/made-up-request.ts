/**
 * One made-up request that every route of all eight functions can be asked with,
 * so that none stops at a missing answer. Wherever a request can name somebody it
 * names "the other client".
 *
 * A test that asks every route (`every-route*.contract.test.ts`) builds its
 * stand-in for the database around the three ids. They stand here without an
 * import of the server, so `vi.hoisted` can fetch them before the mocks are set.
 */
export const CALLER = '11111111-1111-4111-8111-111111111111';
export const OTHER = '22222222-2222-4222-8222-222222222222';
export const RECORD = '33333333-3333-4333-8333-333333333333';

export interface Route {
  /** As a failure names it: `main GET /tasks/all`, `funds GET /funds/website`. */
  name: string;
  method: string;
  router: {
    request: (address: string, init?: RequestInit) => Response | Promise<Response>;
  };
  /** The address inside its router, with the other client and their record filled in. */
  path: string;
}

/** `:clientId` becomes the other client, any other part of an address their record. */
export const filledIn = (pattern: string) =>
  pattern
    .replace(/:token\{[^/]*/g, 'x'.repeat(43))
    .replace(/:(\w+)(\{[^}]*\})?\??/g, (_part, name: string) => {
      if (name === 'domain') return 'risk';
      if (name === 'step') return '1';
      if (name === 'willId') return `${OTHER}-last_will-v1`;
      return /client|user|person|owner|applicant/i.test(name) ? OTHER : RECORD;
    })
    .replace(/\*/g, 'x');

const THEM = {
  ...{ clientId: OTHER, client_id: OTHER, userId: OTHER, user_id: OTHER },
  ...{ clientUserId: OTHER, applicantId: OTHER, id: RECORD, policyId: RECORD },
  ...{ applicationId: RECORD, providerId: RECORD, categoryId: 'risk_planning' },
  ...{ key: `user_profile:${OTHER}:personal_info`, uploadedBy: OTHER },
};
/** One form with what every route asks for. */
const FORM = {
  ...{ ...THEM, name: 'Someone', title: 'Something', email: 'other@example.test', role: 'client' },
  ...{ firstName: 'Some', lastName: 'One', type: 'last_will', status: 'draft', version: 1 },
  ...{ message: 'Hello', content: 'Hello', body: 'Hello', subject: 'Hello', recipients: [OTHER] },
  ...{ inputs: {}, inputData: {}, results: {}, data: { a: 1 }, answers: {}, responses: {} },
  ...{ consent: true, consentAccepted: true, confirmed: true, ids: [RECORD], items: [] },
  ...{ accountStatus: 'approved', applicationData: { a: 1 }, applicationStatus: 'approved' },
  ...{ sessionId: RECORD, answer: 'Hello', messages: [{ role: 'user', content: 'Hello' }] },
  ...{ transactional: { email: true, sms: true }, marketing: { email: true, sms: true } },
  ...{ frequency: 'daily', service: 'risk', serviceLabel: 'Risk', changeType: 'cover' },
  ...{
    changeTypeLabel: 'Cover',
    start_at: '2027-01-04T08:00:00.000Z',
    due_at: '2027-01-04T08:00:00.000Z',
  },
  ...{ end_at: '2027-01-04T09:00:00.000Z', formId: 'risk-fna-step1', domain: 'risk' },
  ...{ fileName: 'form.pdf', base64Content: 'JVBERi0=', token: 'a'.repeat(40), platform: 'web' },
};
/** The same words mean something else to these. */
const BODIES: Record<string, object> = {
  'main PUT /personnel/:id': { ...FORM, role: 'adviser', status: 'active' },
  'main PUT /calendar/events/:id': { ...FORM, status: 'scheduled' },
  'main POST /calendar/reminders': { ...FORM, type: 'follow_up', status: 'pending' },
  'main PUT /calendar/reminders/:id': { ...FORM, type: 'follow_up', status: 'pending' },
};
const FILE_UPLOADS = [
  'main POST /profile/upload',
  'main POST /integrations/policy-documents/upload',
];
function fileForm() {
  const form = new FormData();
  for (const [name, value] of Object.entries(THEM)) form.append(name, value);
  form.append('file', new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' }));
  return form;
}

/** The same request about the caller's own record: every mention of the other client is them. */
export const aboutThemself = (route: Route): Route => ({
  ...route,
  router: {
    request: (address, init) => {
      const own = (text: string) => text.replaceAll(OTHER, CALLER);
      const body = typeof init?.body === 'string' ? own(init.body) : init?.body;
      return route.router.request(own(address), { ...init, body });
    },
  },
});

/**
 * Ask a route as somebody: `as` is the token the stand-in for the sign-in knows
 * them by. `question` goes into the address beside the ids.
 */
export async function askRoute(
  { name, method, router, path }: Route,
  as?: string,
  question: Record<string, string> = {},
): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = as ? { Authorization: `Bearer ${as}` } : {};
  let body: string | FormData | undefined;
  if (FILE_UPLOADS.includes(name)) body = fileForm();
  else if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(BODIES[name] ?? FORM);
  }
  const address = `http://localhost${path}?${new URLSearchParams({ ...THEM, ...question })}`;
  const response = await router.request(address, { method, headers, body });
  return { status: response.status, text: await response.text() };
}
