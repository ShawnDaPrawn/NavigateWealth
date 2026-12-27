import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../api', () => ({
  systemHealthApi: {
    getLastCleanupRun: vi.fn().mockResolvedValue(null),
    runCleanup: vi.fn().mockResolvedValue({ purged: 0, dryRun: true }),
  },
}));

import { SystemHealthPanel } from '../SystemHealthCard';

describe('SystemHealthPanel', () => {
  it('shows the empty history when the status check returns no run', async () => {
    render(<SystemHealthPanel />);
    expect(await screen.findByText('No cleanup run yet')).toBeDefined();
  });

  it('renders Run Cleanup button', () => {
    render(<SystemHealthPanel />);
    expect(screen.getAllByText(/Run Cleanup/i).length).toBeGreaterThan(0);
  });

  it('renders non-empty container', () => {
    const { container } = render(<SystemHealthPanel />);
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });
});
