import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { clearDraft } from '../../components/pages/quote/components/medicalAid/model';
import { ProductQuoteMedical } from '../sections/ProductQuoteMedical';

afterEach(clearDraft);

it('says why a birth year of two digits does not do, and goes on once it is right', () => {
  const contact = { firstName: 'Ann', lastName: 'Example', email: 'ann@example.test', phone: '1' };
  render(
    <MemoryRouter>
      <ProductQuoteMedical contact={contact} onSuccess={vi.fn()} />
    </MemoryRouter>,
  );
  const next = () => screen.getByRole('button', { name: /^Next/ }) as HTMLButtonElement;
  const hint = () => document.getElementById(next().getAttribute('aria-describedby') ?? '');
  const born = (date: string) =>
    fireEvent.change(screen.getByLabelText('Date of birth (preferred)'), {
      target: { value: date },
    });
  fireEvent.click(screen.getByRole('radio', { name: 'Main member only' }));
  expect(hint()?.textContent).toBe('Complete the required fields to continue');

  born('0085-04-05'); // what the field reports for "85"
  expect(next().disabled).toBe(true);
  expect(hint()?.textContent).toBe('Check the dates of birth and ages');

  born('1985-04-05');
  expect(next().disabled).toBe(false);
  expect(hint()).toBeNull();
});
