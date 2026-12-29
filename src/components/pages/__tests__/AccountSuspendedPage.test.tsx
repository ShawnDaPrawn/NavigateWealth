import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AccountSuspendedPage } from '../AccountSuspendedPage';

describe('AccountSuspendedPage', () => {
  it('renders without crashing', () => {
    const { container } = render(<AccountSuspendedPage />);
    expect(container.firstChild).toBeDefined();
  });

  it('renders account suspended heading', () => {
    render(<AccountSuspendedPage />);
    expect(screen.getByText(/account suspended/i)).toBeDefined();
  });

  it('renders support contact information', () => {
    render(<AccountSuspendedPage />);
    expect(screen.getByText(/Call Us/i)).toBeDefined();
  });

  it('says since when, and gives no reason: that note is for staff', () => {
    render(<AccountSuspendedPage suspendedAt="2026-01-01T09:00:00Z" />);
    screen.getByText('Suspended on 01 Jan 2026');
    expect(document.body.textContent).not.toMatch(/reason for suspension|activity review/i);
  });

  it('names no day that it does not know', () => {
    render(<AccountSuspendedPage />);
    expect(screen.queryByText(/Suspended on/)).toBeNull();
  });
});
