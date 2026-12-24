import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HeroPageHeader } from '../components/HeroPageHeader';

describe('public page header', () => {
  it('keeps the heading separate from the greeting, description and actions', () => {
    const onStart = vi.fn();
    const { rerender } = render(
      <HeroPageHeader
        compact
        title="Ask Vasco"
        greeting="Welcome"
        subtitle="Ask a financial question"
        icon={() => <svg aria-label="Vasco" role="img" />}
        actions={<button onClick={onStart}>New question</button>}
      >
        <a href="/contact">Speak to an adviser</a>
      </HeroPageHeader>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Ask Vasco' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Vasco' })).toBeTruthy();
    expect(screen.getByText('Welcome')).toBeTruthy();
    expect(screen.getByText('Ask a financial question')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Speak to an adviser' }).getAttribute('href')).toBe(
      '/contact',
    );
    fireEvent.click(screen.getByRole('button', { name: 'New question' }));
    expect(onStart).toHaveBeenCalledTimes(1);

    rerender(<HeroPageHeader title="Resources" />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Resources');
    expect(screen.queryByText('Welcome')).toBeNull();
    expect(screen.queryByText('Ask a financial question')).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
