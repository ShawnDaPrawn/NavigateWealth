import { expect, it } from 'vitest';
import { render, screen } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import { PrefillBanner } from '../PrefillBanner';

it('keeps a complex client id intact in the profile link', () => {
  const clientId = 'client/32&mode=any';
  render(
    <MemoryRouter>
      <PrefillBanner clientId={clientId} missingProfileHints={['Age', 'Salary']} />
    </MemoryRouter>,
  );
  expect(screen.getByText(/Age, Salary/)).toBeTruthy();
  const link = screen.getByRole('link', { name: 'Edit client profile' }) as HTMLAnchorElement;
  expect(new URL(link.href).searchParams.get('clientId')).toBe(clientId);
});
