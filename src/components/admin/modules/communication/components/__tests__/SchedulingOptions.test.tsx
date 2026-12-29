import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SchedulingOptions } from '../SchedulingOptions';

afterEach(cleanup);

describe('SchedulingOptions', () => {
  it('is a Send now | Schedule segmented control', () => {
    const onChange = vi.fn();
    render(<SchedulingOptions config={{ type: 'immediate' }} onChange={onChange} />);
    expect(screen.getByRole('tablist', { name: 'When to send' })).toBeDefined();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Schedule' }));
    expect(onChange).toHaveBeenCalledWith({ type: 'scheduled' });
  });

  it('shows date, time and Repeat this email once scheduled', () => {
    const onChange = vi.fn();
    render(<SchedulingOptions config={{ type: 'scheduled' }} onChange={onChange} />);
    expect(screen.getByText('Date')).toBeDefined();
    fireEvent.click(screen.getByRole('switch', { name: /Repeat this email/ }));
    expect(onChange).toHaveBeenCalledWith({ type: 'scheduled', isRecurring: true });
  });

  it('names the chosen day as the app does everywhere, with the day first', () => {
    const plan = { type: 'scheduled' as const, startDate: new Date(2026, 11, 30) };
    render(<SchedulingOptions config={plan} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /30 Dec 2026/ })).toBeDefined();
  });
});
