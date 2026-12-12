import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmailSignatureGenerator } from '../EmailSignatureGenerator';

beforeEach(() => {
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('EmailSignatureGenerator', () => {
  it('renders the heading', () => {
    render(<EmailSignatureGenerator />);
    expect(screen.getByText('Email signature generator')).toBeDefined();
  });

  it('marks the full name as required', () => {
    render(<EmailSignatureGenerator />);
    expect(screen.getByLabelText(/Full name/).getAttribute('aria-required')).toBe('true');
  });

  it('offers a light and a dark theme, not templates', () => {
    render(<EmailSignatureGenerator />);
    const group = screen.getByRole('group', { name: 'Theme' });
    expect(group.textContent).toContain('Light');
    expect(group.textContent).toContain('Dark');
    expect(screen.queryByText(/Modern|Elegant/)).toBeNull();
  });

  it('offers copy, image and HTML downloads', () => {
    render(<EmailSignatureGenerator />);
    expect(screen.getByRole('button', { name: 'Copy signature' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download image' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Download HTML' })).toBeDefined();
  });
});
