/**
 * The contact details on the one quote page a visitor can land on directly
 * (`/get-quote/medical-aid`). They are checked there and then: a mistake in one
 * used to come back only after the whole questionnaire, as "Validation failed".
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { fireEvent, render, screen } from '@/test/utils';
import { loadGatewaySession } from '../../components/pages/quote/gatewaySession';
import NavigatorProductQuotePage from '../pages/NavigatorProductQuotePage';
import NavigatorQuoteContactPage from '../pages/NavigatorQuoteContactPage';

// Stands in for the questions of any service: only their end matters here.
vi.mock('../sections/ProductQuoteTax', () => ({
  ProductQuoteTax: ({ onSuccess }: { onSuccess: () => void }) => (
    <button onClick={onSuccess}>Send the quote</button>
  ),
}));

const WAITING = 'Please fill in all contact details above to start the quote wizard.';

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => sessionStorage.clear());

it('says beside the field what is wrong, and starts the questionnaire once it is right', () => {
  render(
    <MemoryRouter initialEntries={['/get-quote/medical-aid']}>
      <Routes>
        <Route path="/get-quote/:service" element={<NavigatorProductQuotePage />} />
      </Routes>
    </MemoryRouter>,
  );
  type('First Name', 'Ann');
  type('Last Name', 'Lee');
  type('Phone', '082 000');
  fireEvent.blur(screen.getByLabelText('Phone'));
  type('Email', 'ann@example.com.');
  // Nothing is said about an address that is still being typed.
  expect(screen.queryByText('Enter a valid email address')).toBeNull();
  const email = screen.getByLabelText('Email');
  fireEvent.blur(email);

  expect(email.getAttribute('aria-invalid')).toBe('true');
  expect(document.getElementById(email.getAttribute('aria-describedby')!)!.textContent).toBe(
    'Enter a valid email address',
  );
  expect(screen.getByText('Enter a valid phone number')).toBeDefined();
  expect(screen.getByText(WAITING)).toBeDefined();

  type('Email', 'ann@example.com');
  type('Phone', '082 000 0000');
  expect(email.hasAttribute('aria-invalid')).toBe(false);
  expect(screen.queryByText(WAITING)).toBeNull();
  expect(screen.getByRole('heading', { level: 3, name: 'Who needs cover?' })).toBeDefined();
});

it('opens "Your details" as it was filled in when the visitor goes back to it', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ success: true, submissionEntryId: 'submission-1' })),
  );
  render(
    <MemoryRouter initialEntries={['/get-quote/risk-management/contact']}>
      <Routes>
        <Route path="/get-quote/:service" element={<NavigatorProductQuotePage />} />
        <Route path="/get-quote/:service/contact" element={<NavigatorQuoteContactPage />} />
      </Routes>
    </MemoryRouter>,
  );
  const details: Array<[RegExp, string]> = [
    [/^First name/, 'Ann'],
    [/^Surname/, 'Lee'],
    [/^Email address/, 'ann@example.com'],
    [/^Contact number/, '082 000 0000'],
  ];
  for (const [label, value] of details) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: /Continue to Quote Details/ }));
  fireEvent.click(await screen.findByRole('link', { name: 'Back' }));

  for (const [label, value] of details) {
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(value);
  }
  vi.unstubAllGlobals();
});

it('keeps the details typed on the medical aid page through a reload', () => {
  const page = (
    <MemoryRouter initialEntries={['/get-quote/medical-aid']}>
      <Routes>
        <Route path="/get-quote/:service" element={<NavigatorProductQuotePage />} />
      </Routes>
    </MemoryRouter>
  );
  const { unmount } = render(page);
  type('First Name', 'Ann');
  unmount();
  render(page);
  expect((screen.getByLabelText('First Name') as HTMLInputElement).value).toBe('Ann');
});

it('lets go of the contact details once the quote is sent', () => {
  const contact = {
    firstName: 'Ann',
    lastName: 'Lee',
    email: 'ann@example.com',
    phone: '082 000 0000',
  };
  render(
    <MemoryRouter initialEntries={[{ pathname: '/get-quote/tax-planning', state: { contact } }]}>
      <Routes>
        <Route path="/get-quote/:service" element={<NavigatorProductQuotePage />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(loadGatewaySession()).toEqual(contact);
  fireEvent.click(screen.getByRole('button', { name: 'Send the quote' }));
  expect(loadGatewaySession()).toEqual({});
});
