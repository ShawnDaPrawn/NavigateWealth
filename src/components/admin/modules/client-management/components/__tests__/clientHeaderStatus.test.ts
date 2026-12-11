import { describe, expect, it } from 'vitest';
import { clientHeaderPills } from '../clientHeaderStatus';

const labels = (...args: Parameters<typeof clientHeaderPills>) =>
  clientHeaderPills(...args).map((pill) => `${pill.label}:${pill.tone}`);

describe('clientHeaderPills', () => {
  it('shows one pill in the usual cases', () => {
    expect(labels('active', true)).toEqual(['Active:green']);
    expect(labels('active', false)).toEqual(['In application:gray']);
    expect(labels('suspended', true)).toEqual(['Suspended:amber']);
    expect(labels('closed', true)).toEqual(['Closed:red']);
  });

  it('never says "Active" beside "In application"', () => {
    for (const account of ['active', 'suspended', 'closed'] as const) {
      const pills = labels(account, false);
      expect(pills).toContain('In application:gray');
      expect(pills).not.toContain('Active:green');
    }
  });

  it('keeps both facts when the account is not active and the application is open', () => {
    expect(labels('suspended', false)).toEqual(['Suspended:amber', 'In application:gray']);
    expect(labels('closed', false)).toEqual(['Closed:red', 'In application:gray']);
  });
});
