import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { OGImageGeneratorPage } from '../OGImageGeneratorPage';
import { RobotsTxtPage } from '../RobotsTxtPage';
import { LegalPdfQaPage } from '../LegalPdfQaPage';

it('switches both the image and export filename for the risk preview', () => {
  render(<OGImageGeneratorPage />);
  const filename = screen.getByText('Filename');
  expect(filename.nextElementSibling?.textContent).toBe('og-default.jpg');
  fireEvent.click(screen.getByRole('button', { name: /Risk Management/ }));
  expect(filename.nextElementSibling?.textContent).toBe('og-risk-management.jpg');
  expect(screen.getByText(/Insurance & Protection/)).toBeTruthy();
});

it('reports a legal document that is not available for public preview', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ available: false })),
  );
  try {
    render(
      <MemoryRouter>
        <LegalPdfQaPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('Re-run selected'));
    expect(await screen.findByText('Fixture is not publicly available')).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/resources/legal/'),
      expect.anything(),
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it('allows the public site while disallowing private client and admin routes', () => {
  const body = document.body;
  const style = document.documentElement.style.cssText;
  // This standalone page replaces the document body with plain text.
  const temporaryBody = document.createElement('body');
  document.documentElement.replaceChild(temporaryBody, body);
  try {
    render(<RobotsTxtPage />);
    const lines = temporaryBody.querySelector('pre')?.textContent?.split('\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /profile',
        'Disallow: /e-signatures',
        expect.stringMatching(/^Sitemap: https:\/\/.+\/sitemap\.xml$/),
      ]),
    );
  } finally {
    document.documentElement.replaceChild(body, temporaryBody);
    document.documentElement.style.cssText = style;
  }
});
