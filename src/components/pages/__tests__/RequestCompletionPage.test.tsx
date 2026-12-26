import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { toast } from 'sonner';
import { LINK_CLOSED_MESSAGE } from '@/utils/formRequests';
import { RequestCompletionPage } from '../RequestCompletionPage';

vi.mock('@/site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('@/utils/supabase/info', () => ({ projectId: 'fixture' }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Exercise the real interactive form without importing the rest of the admin module.
vi.mock(
  '@/components/admin/modules/resources',
  () => import('@/components/admin/modules/resources/builder/InteractiveFormRenderer'),
);

const network = vi.fn<typeof fetch>();
const originalScroll = HTMLElement.prototype.scrollIntoView;
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', network);
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  HTMLElement.prototype.scrollIntoView = originalScroll;
});

const endpoint =
  'https://fixture.supabase.co/functions/v1/make-server-91ed8379/form-requests/request-7';
const request = {
  id: 'request-7',
  formName: 'Annual review',
  recipientName: 'Alex Example',
  status: 'sent',
};
const nameField = {
  id: 'name',
  label: 'Full name',
  type: 'text',
  required: true,
  placeholder: 'Your name',
};
const submitted = 'Thank You!';
const submitLabel = 'Submit Response';
const noSubmit = () => expect(screen.queryByRole('button', { name: submitLabel })).toBeNull();
const submit = () => fireEvent.click(screen.getByRole('button', { name: submitLabel }));
const fill = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const enter = (placeholder: string, value: string) =>
  fill(screen.getByPlaceholderText(placeholder), value);
const radio = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
function visit() {
  render(
    <MemoryRouter initialEntries={['/requests/request-7']}>
      <Routes>
        <Route path="/requests/:id" element={<RequestCompletionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}
async function load(form: Record<string, unknown>) {
  network.mockResolvedValueOnce(Response.json({ request: { ...request, ...form } }));
  visit();
  await screen.findByRole('heading', { name: 'Annual review' });
}
function expectSubmission(responses: Record<string, unknown>) {
  const [url, options] = network.mock.calls.at(-1)!;
  expect(url).toBe(endpoint + '/submit');
  expect(options?.method).toBe('POST');
  expect(options?.headers).toEqual({ 'Content-Type': 'application/json' });
  expect(JSON.parse(String(options?.body))).toEqual({ responses });
}

it('loads from the public link without a session and hides form contents until the request arrives', async () => {
  const pending = Promise.withResolvers<Response>();
  network.mockReturnValueOnce(pending.promise);
  visit();
  expect(screen.getByRole('status')).toBeTruthy();
  noSubmit();
  expect(network).toHaveBeenCalledExactlyOnceWith(endpoint);
  pending.resolve(Response.json({ request: { ...request, fields: [nameField] } }));
  await screen.findByText('Alex Example');
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.getByRole('heading', { name: request.formName })).toBeTruthy();
  expect(screen.getByText('All information provided will be treated as confidential')).toBeTruthy();
  expect(screen.getByPlaceholderText('Your name')).toBeTruthy();
});

it.each([
  ['withdrawn', () => new Response(null, { status: 410 }), LINK_CLOSED_MESSAGE],
  ['unknown', () => new Response(null, { status: 404 }), /Failed to load request/],
  ['unreadable', () => new Response('invalid JSON'), /Failed to load request/],
  ['offline', () => Promise.reject(new Error('Offline')), /Failed to load request/],
] as const)('keeps the form unavailable for %s requests', async (_, answer, message) => {
  network.mockImplementationOnce(async () => answer());
  visit();
  await screen.findByText(message);
  noSubmit();
  expect(network).toHaveBeenCalledOnce();
  expect(toast.success).not.toHaveBeenCalled();
});

it('acknowledges an already submitted request without exposing fields or posting again', async () => {
  network.mockResolvedValueOnce(
    Response.json({ request: { ...request, status: 'submitted', fields: [nameField] } }),
  );
  visit();
  await screen.findByText(submitted);
  noSubmit();
  expect(screen.queryByText(request.recipientName)).toBeNull();
  expect(screen.queryByPlaceholderText('Your name')).toBeNull();
  expect(network).toHaveBeenCalledOnce();
});

it('validates legacy questions in order and sends only answers, preserving their data types', async () => {
  const fields = [
    { type: 'header', id: 'heading', label: 'Contact details' },
    {
      type: 'paragraph',
      id: 'intro',
      label: 'Intro',
      description: 'Use your preferred contact address.',
    },
    nameField,
    { type: 'email', id: 'email', label: 'Email', placeholder: 'Email address', required: true },
    { type: 'phone', id: 'phone', label: 'Phone', placeholder: 'Number' },
    { type: 'date', id: 'date', label: 'Review date' },
    { type: 'number', id: 'amount', label: 'Monthly savings', placeholder: 'Amount' },
    {
      type: 'textarea',
      id: 'notes',
      label: 'Comments',
      placeholder: 'Details',
      description: 'Optional notes',
    },
    { type: 'radio', id: 'meeting', label: 'Meeting format', options: ['Remote', 'Office'] },
    { type: 'select', id: 'time', label: 'Time', options: ['Morning', 'Evening'], required: true },
    { type: 'checkbox', id: 'topics', label: 'Interests', options: ['Risk', 'Retirement', 'Tax'] },
    { type: 'toggle', id: 'copy', label: 'Send a copy' },
    { type: 'unknown', id: 'retired', label: 'Retired question' },
  ];
  await load({ blocks: [], fields });
  expect(screen.getByRole('heading', { name: 'Contact details' })).toBeTruthy();
  expect(screen.getByText('Use your preferred contact address.')).toBeTruthy();
  expect(screen.getByText('Optional notes')).toBeTruthy();
  expect(screen.getAllByText('Required')).toHaveLength(3);
  submit();
  expect(toast.error).toHaveBeenCalledWith(
    'Please fill in all required fields: Full name, Email, Time',
  );
  enter('Your name', 'Alex Example');
  enter('Email address', 'alex@example.test');
  submit();
  expect(toast.error).toHaveBeenLastCalledWith('Please fill in all required fields: Time');
  expect(network).toHaveBeenCalledOnce();
  enter('Number', '0000000000');
  enter('Amount', '2500.75');
  enter('Details', 'Review investments');
  fill(document.querySelector('input[type="date"]')!, '2027-03-15');
  radio('Office');
  radio('Remote');
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name: 'Evening' }), { key: 'Enter' });
  for (const name of ['Risk', 'Tax', 'Risk', 'Retirement']) {
    fireEvent.click(screen.getByRole('checkbox', { name }));
  }
  fireEvent.click(screen.getByRole('switch'));
  const pending = Promise.withResolvers<Response>();
  network.mockReturnValueOnce(pending.promise);
  submit();
  expect(screen.getByRole('button', { name: submitLabel }).hasAttribute('disabled')).toBe(true);
  submit();
  expect(network).toHaveBeenCalledTimes(2);
  expectSubmission({
    name: 'Alex Example',
    email: 'alex@example.test',
    phone: '0000000000',
    amount: '2500.75',
    notes: 'Review investments',
    date: '2027-03-15',
    meeting: 'Remote',
    time: 'Evening',
    topics: ['Tax', 'Retirement'],
    copy: true,
  });
  pending.resolve(new Response(null, { status: 204 }));
  await screen.findByText(submitted);
  noSubmit();
  expect(toast.success).toHaveBeenCalledWith('Form submitted successfully!');
});

it('keeps the draft editable after a failed send and accepts a duplicate from another tab', async () => {
  await load({ fields: [nameField] });
  network
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  enter('Your name', 'Alex');
  submit();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('Failed to submit form. Please try again.'),
  );
  expect(screen.getByDisplayValue('Alex')).toBeTruthy();
  expectSubmission({ name: 'Alex' });
  expect(toast.success).not.toHaveBeenCalled();
  enter('Your name', 'Alex Example');
  submit();
  await screen.findByText(submitted);
  expectSubmission({ name: 'Alex Example' });
  expect(network).toHaveBeenCalledTimes(3);
  noSubmit();
});

it('stops accepting responses if the link is withdrawn while the form is open', async () => {
  await load({});
  network.mockResolvedValueOnce(new Response(null, { status: 410 }));
  submit();
  await screen.findByText(LINK_CLOSED_MESSAGE);
  expectSubmission({});
  noSubmit();
  expect(screen.queryByText(submitted)).toBeNull();
  expect(toast.success).not.toHaveBeenCalled();
});

it.each(['Yes', 'No'])('validates only visible grid questions when cover is %s', async (answer) => {
  const blocks = [
    {
      id: 'option',
      type: 'radio_options',
      data: { label: 'Existing cover?', options: ['Yes', 'No'] },
    },
    {
      id: 'main',
      type: 'field_grid',
      data: {
        columns: 2,
        fields: [
          { key: 'client', label: 'Account holder', required: true },
          { label: 'Reference', required: true },
          { label: 'Notes' },
        ],
      },
    },
    {
      id: 'cover',
      type: 'field_grid',
      data: { columns: 1, fields: [{ label: 'Policy details', required: true, lines: 3 }] },
      visibilityRule: {
        matchAny: false,
        conditions: [{ fieldKey: 'radio_option', operator: 'equals', value: 'Yes' }],
      },
    },
  ];
  await load({ fields: [nameField], blocks });
  expect(screen.queryByPlaceholderText('Your name')).toBeNull();
  expect(screen.queryByLabelText(/Policy details/)).toBeNull();
  submit();
  expect(toast.error).toHaveBeenCalledWith(
    'Please fill in all required fields: Account holder, Reference',
  );
  fill(screen.getByLabelText(/Account holder/), 'Alex Example');
  fill(screen.getByLabelText(/Reference/), 'R-01');
  radio('Yes');
  submit();
  expect(toast.error).toHaveBeenLastCalledWith(
    'Please fill in all required fields: Policy details',
  );
  expect(network).toHaveBeenCalledOnce();
  const responses = { radio_option: answer, client: 'Alex Example', field_main_1: 'R-01' };
  if (answer === 'Yes') {
    fill(screen.getByLabelText(/Policy details/), 'Life cover');
  } else {
    radio('No');
    expect(screen.queryByLabelText(/Policy details/)).toBeNull();
  }
  network.mockResolvedValueOnce(Response.json({ success: true }));
  submit();
  await screen.findByText(submitted);
  expectSubmission(answer === 'Yes' ? { ...responses, field_cover_0: 'Life cover' } : responses);
  expect(network).toHaveBeenCalledTimes(2);
});
