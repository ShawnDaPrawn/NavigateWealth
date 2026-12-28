/* eslint-disable react-refresh/only-export-components */
/**
 * Shared test utilities for the SPA suite (Phase 4).
 *
 * Re-exports everything from React Testing Library and adds helpers that wrap
 * the providers component tests repeatedly need, so individual tests stop
 * re-implementing the boilerplate. Import from `@/test/utils` instead of
 * `@testing-library/react` to get both.
 */
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { fireEvent, render, type RenderOptions } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DataRouter } from './DataRouter';
import { vi } from 'vitest';

export * from '@testing-library/react';

/** A QueryClient with retries off so failed queries fail fast and deterministically. */
export function makeTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

/**
 * Render a component wrapped in a fresh QueryClientProvider. Use for components
 * that call react-query hooks (e.g. ClientOverviewTab). Returns the RTL result
 * plus the `queryClient` so a test can seed or inspect the cache. A `wrapper`
 * goes inside the provider.
 */
export function renderWithQueryClient(
  ui: ReactElement,
  { wrapper: Inner = Fragment, ...options }: RenderOptions = {},
) {
  const queryClient = makeTestQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <Inner>{children}</Inner>
    </QueryClientProvider>
  );
  return { queryClient, ...render(ui, { wrapper: Wrapper, ...options }) };
}

/** `render`, inside the kind of router the app has: for a page that asks before it is left. */
export const renderInRouter = (ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) =>
  render(ui, { wrapper: DataRouter, ...options });

/** Whether the browser would ask before its window is closed: the page has something to lose. */
export function asksBeforeClosing() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

/**
 * A browser takes the keyboard out of a field that is switched off; jsdom leaves it there.
 * Call this once the field is off. `focus` tells whether the field was given the keyboard
 * again, and `restore` ends the pretence.
 */
export function takeKeyboardFrom(field: HTMLElement) {
  fireEvent.focusOut(field);
  const nowhere = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
  return { focus: vi.spyOn(field, 'focus'), restore: () => nowhere.mockRestore() };
}
