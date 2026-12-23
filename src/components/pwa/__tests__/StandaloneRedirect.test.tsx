import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const mockNavigate = vi.fn();
let standalone = true;
let signedIn = false;

vi.mock('react-router', async () => {
  const actual = await vi.importActual<typeof import('react-router')>('react-router');
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('../../../utils/pwa/displayMode', () => ({
  isStandaloneDisplay: () => standalone,
}));

vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: signedIn, user: null }),
}));

vi.mock('../../auth/RouteGuards', () => ({
  getAuthenticatedRedirectPath: () => '/dashboard',
}));

import { StandaloneRedirect } from '../StandaloneRedirect';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <StandaloneRedirect />
    </MemoryRouter>,
  );
}

describe('StandaloneRedirect', () => {
  beforeEach(() => {
    standalone = true;
    signedIn = false;
    mockNavigate.mockReset();
  });

  it('keeps portal entry at the root', () => {
    renderAt('/');
    expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
  });
  it.each(['/about', '/resources', '/contact', '/services', '/get-quote', '/legal/privacy'])(
    'keeps the full destination at %s',
    (path) => {
      renderAt(path + '?ref=qa#fees');
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(screen.getByRole('link', { name: 'Open in browser' }).getAttribute('href')).toBe(
        'https://www.navigatewealth.co' + path + '?ref=qa#fees',
      );
      fireEvent.click(screen.getByText('Continue to the app instead'));
      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true });
    },
  );
  it('offers the portal to approved clients without discarding the link', () => {
    signedIn = true;
    renderAt('/services');
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Continue to the app instead'));
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true });
  });
  it('does NOT bounce an article link — it must open on the website', () => {
    renderAt('/resources/article/some-insight');
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does nothing in a normal browser tab', () => {
    standalone = false;
    renderAt('/about');
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
