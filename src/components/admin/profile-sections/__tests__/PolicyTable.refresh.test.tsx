/**
 * PolicyTable — Per-Policy Refresh Control
 * ========================================
 * (The layout of the schedules is pinned in PolicyTable.schedule.test.tsx.)
 *
 * The smallest unit of portal work used to be every policy a provider has in a
 * category, so an adviser looking at one stale value had no way to say "just
 * refresh this one". This is the control that fixes that, and it sits on the
 * policy's schedule in the client record rather than three tabs away in admin.
 *
 * Pinned here: the control only appears when a refresh handler is supplied, it
 * hands back the policy it belongs to, it is suppressed for archived policies
 * (which are not queued by the server either), and it cannot be fired twice
 * while a refresh is already in flight.
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import { PolicyTable, type PolicyRecord, type SchemaField } from '../PolicyTable';

const structure: SchemaField[] = [{ id: 'current_value', name: 'Current Value', type: 'currency' }];

const policy: PolicyRecord = {
  id: 'pol-1',
  categoryId: 'retirement_pre',
  providerId: 'allan-gray',
  providerName: 'Allan Gray',
  archived: false,
  data: { current_value: 125000 },
};

function makeProps(over: Partial<Parameters<typeof PolicyTable>[0]> = {}) {
  return {
    title: 'Pre-Retirement',
    policies: [policy],
    structure,
    clientId: 'client-1',
    onEdit: vi.fn(),
    onArchive: vi.fn(),
    onReinstate: vi.fn(),
    onDelete: vi.fn(),
    formatFieldValue: (_field: SchemaField, value: unknown) => String(value ?? ''),
    ...over,
  } as Parameters<typeof PolicyTable>[0];
}

describe('PolicyTable — where the values last came from', () => {
  it('says the values were entered by hand when no automated source has updated them', () => {
    render(<PolicyTable {...makeProps()} />);
    expect(screen.getByText('Entered by hand')).toBeDefined();
  });

  it('names the provider portal and the date of the last portal update', () => {
    render(
      <PolicyTable
        {...makeProps({
          policies: [
            {
              ...policy,
              integrationSyncHistory: [
                {
                  runId: 'r1',
                  providerId: 'allan-gray',
                  categoryId: 'retirement_pre',
                  publishedAt: '2026-09-05T10:52:58.410Z',
                  source: 'portal',
                  fieldsApplied: ['current_value'],
                },
              ],
            },
          ],
        })}
      />,
    );
    expect(screen.getByText(/^Provider portal, /)).toBeDefined();
  });

  it('distinguishes a value that came from a policy document', () => {
    render(
      <PolicyTable
        {...makeProps({
          policies: [
            {
              ...policy,
              integrationSyncHistory: [
                {
                  runId: 'd1',
                  providerId: 'allan-gray',
                  categoryId: 'retirement_pre',
                  publishedAt: '2026-09-05T10:52:58.410Z',
                  source: 'document',
                  fieldsApplied: ['current_value'],
                },
              ],
            },
          ],
        })}
      />,
    );
    expect(screen.getByText(/^Policy document, /)).toBeDefined();
  });

  it('reports the most recent entry when a policy has several', () => {
    render(
      <PolicyTable
        {...makeProps({
          policies: [
            {
              ...policy,
              integrationSyncHistory: [
                {
                  runId: 'd1',
                  providerId: 'allan-gray',
                  categoryId: 'retirement_pre',
                  publishedAt: '2026-01-01T00:00:00.000Z',
                  source: 'document',
                  fieldsApplied: [],
                },
                {
                  runId: 'r2',
                  providerId: 'allan-gray',
                  categoryId: 'retirement_pre',
                  publishedAt: '2026-09-05T10:52:58.410Z',
                  source: 'portal',
                  fieldsApplied: [],
                },
              ],
            },
          ],
        })}
      />,
    );
    expect(screen.getByText(/^Provider portal, /)).toBeDefined();
    expect(screen.queryByText(/policy document/)).toBeNull();
  });

  it('ignores an unparseable timestamp rather than rendering "Invalid Date"', () => {
    render(
      <PolicyTable
        {...makeProps({
          policies: [
            {
              ...policy,
              integrationSyncHistory: [
                {
                  runId: 'r1',
                  providerId: 'allan-gray',
                  categoryId: 'retirement_pre',
                  publishedAt: 'not-a-date',
                  source: 'portal',
                  fieldsApplied: [],
                },
              ],
            },
          ],
        })}
      />,
    );
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
    expect(screen.getByText('Entered by hand')).toBeDefined();
  });
});

// Refresh from provider sits in each row's ⋯ menu (design: CM 7, less-used actions in row ⋯).
async function openRowMenu(index = 0) {
  fireEvent.pointerDown(screen.getAllByRole('button', { name: 'More policy actions' })[index], {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole('menu');
}
const refreshItem = () => screen.queryByRole('menuitem', { name: 'Refresh from provider' });

describe('PolicyTable — refresh from provider', () => {
  it('shows no refresh control when no handler is supplied', async () => {
    render(<PolicyTable {...makeProps()} />);
    await openRowMenu();
    expect(refreshItem()).toBeNull();
  });

  it('shows the control once a handler is supplied', async () => {
    render(<PolicyTable {...makeProps({ onRefreshFromProvider: vi.fn() })} />);
    await openRowMenu();
    expect(refreshItem()).not.toBeNull();
  });

  it('hands back the policy the row belongs to', async () => {
    const onRefreshFromProvider = vi.fn();
    render(<PolicyTable {...makeProps({ onRefreshFromProvider })} />);
    await openRowMenu();
    fireEvent.click(refreshItem()!);
    expect(onRefreshFromProvider).toHaveBeenCalledTimes(1);
    expect(onRefreshFromProvider.mock.calls[0][0].id).toBe('pol-1');
  });

  it('offers no refresh on an archived policy, which the server will not queue either', async () => {
    render(
      <PolicyTable
        {...makeProps({
          policies: [{ ...policy, archived: true }],
          onRefreshFromProvider: vi.fn(),
        })}
      />,
    );
    await openRowMenu();
    expect(refreshItem()).toBeNull();
  });

  it('cannot be fired again while that policy is already refreshing', async () => {
    const onRefreshFromProvider = vi.fn();
    render(<PolicyTable {...makeProps({ onRefreshFromProvider, refreshingPolicyId: 'pol-1' })} />);
    await openRowMenu();
    const item = refreshItem()!;
    expect(item.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(item);
    expect(onRefreshFromProvider).not.toHaveBeenCalled();
  });

  it('leaves other rows clickable while one is refreshing', async () => {
    const onRefreshFromProvider = vi.fn();
    render(
      <PolicyTable
        {...makeProps({
          policies: [policy, { ...policy, id: 'pol-2' }],
          onRefreshFromProvider,
          refreshingPolicyId: 'pol-1',
        })}
      />,
    );
    await openRowMenu(1);
    const item = refreshItem()!;
    expect(item.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(item);
    expect(onRefreshFromProvider.mock.calls[0][0].id).toBe('pol-2');
  });
});

describe('PolicyTable — retired parent field ids', () => {
  it('shows a legacy retirement fund value on the pre-retirement schedule', () => {
    render(
      <PolicyTable
        {...makeProps({
          structure: [
            {
              id: 'ret_pre_3',
              name: 'Current Value',
              type: 'currency',
              keyId: 'retirement_fund_value',
            },
          ],
          policies: [
            {
              ...policy,
              categoryId: 'retirement_planning',
              data: { ret_3: 250000 },
            },
          ],
        })}
      />,
    );

    // Not a blank schedule: the retired `ret_3` value is the "Current Value" line.
    expect(screen.getByText('Current Value')).toBeDefined();
    expect(screen.getByText('250000')).toBeDefined();
  });
});
