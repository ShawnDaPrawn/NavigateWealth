/** Rendering and spies shared by the report, people and per-person screens' tests. */
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { CompliancePages } from '../../pages';
import { fakePages } from './b2Fixtures';

export function renderScreen(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Pages whose every navigation is a spy. */
export function spyPages() {
  return {
    ...fakePages(),
    openReport: vi.fn(),
    openSubject: vi.fn(),
    openList: vi.fn(),
    openRegister: vi.fn(),
    openRmcp: vi.fn(),
    openOverview: vi.fn(),
    openTab: vi.fn(),
    close: vi.fn(),
  } satisfies CompliancePages;
}
