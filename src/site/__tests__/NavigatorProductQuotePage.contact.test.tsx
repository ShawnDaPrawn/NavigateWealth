/**
 * The contact details on the one quote page a visitor can land on directly
 * (`/get-quote/medical-aid`). They are checked there and then: a mistake in one
 * used to come back only after the whole questionnaire, as "Validation failed".
 */
import { beforeEach, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { fireEvent, render, screen } from '@/test/utils';
import NavigatorProductQuotePage from '../pages/NavigatorProductQuotePage';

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
