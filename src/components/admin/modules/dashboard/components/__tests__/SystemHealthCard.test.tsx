import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../api', () => ({
  systemHealthApi: {
    getLastCleanupRun: vi.fn().mockResolvedValue(null),
    runCleanup: vi.fn().mockResolvedValue({ purged: 0, dryRun: true }),
  },
}));

import { systemHealthApi } from '../../api';
import { SystemHealthPanel } from '../SystemHealthCard';

describe('SystemHealthPanel', () => {
  it('shows the empty history when the status check returns no run', async () => {
    render(<SystemHealthPanel />);
    expect(await screen.findByText('No cleanup run yet')).toBeDefined();
  });

  it('says that the last cleanup could not be read, not that none has run', async () => {
    vi.mocked(systemHealthApi.getLastCleanupRun).mockRejectedValueOnce(new Error('Offline'));
    render(<SystemHealthPanel />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be read');
    expect(screen.queryByText('No cleanup run yet')).toBeNull();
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
