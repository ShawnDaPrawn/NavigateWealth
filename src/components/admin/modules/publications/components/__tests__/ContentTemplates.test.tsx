import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

vi.mock('../../api', () => ({
  PublicationsAPI: {
    Templates: {
      getTemplates: vi.fn().mockResolvedValue([]),
      createTemplate: vi.fn(),
      updateTemplate: vi.fn(),
      deleteTemplate: vi.fn(),
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

import { ContentTemplates } from '../ContentTemplates';

describe('ContentTemplates', () => {
  it('shows the empty state after the template query resolves', async () => {
    render(<ContentTemplates />);
    expect(await screen.findByText('No templates yet')).toBeDefined();
  });

  it('renders non-empty container', () => {
    const { container } = render(<ContentTemplates />);
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });
});
