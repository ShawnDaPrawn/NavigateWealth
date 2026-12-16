/**
 * "Download report" makes the policy summary PDF (design: Report 1-5) through
 * the reports function, which keeps a copy in the client's documents; the
 * page only saves the file and says where the copy is.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';

const makePolicySummary = vi.fn();
const saveFile = vi.fn();
vi.mock('../../../../utils/reports/reportsApi', () => ({
  reportsApi: { makePolicySummary: (id: string) => makePolicySummary(id) },
  saveFile: (blob: Blob, name: string) => saveFile(blob, name),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

vi.mock('../../../../shared/api/clientPolicies', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../shared/api/clientPolicies')>();
  return {
    ...actual,
    clientPoliciesQueryOptions: (clientId: string) => ({
      queryKey: ['policies', clientId],
      queryFn: async () => [],
    }),
  };
});
vi.mock('../PolicyOverviewTab', () => ({
  PolicyOverviewTab: (props: { headerAction?: ReactNode }) => (
    <div data-testid="overview">{props.headerAction}</div>
  ),
}));
vi.mock('../PolicyCategoryTab', () => ({ PolicyCategoryTab: () => <div /> }));

const { PolicyDetailsSection } = await import('../PolicyDetailsSection');

const CLIENT = { id: 'client-1', firstName: 'Thandi', lastName: 'Nkosi' };

function render() {
  return renderWithQueryClient(
    <MemoryRouter>
      <PolicyDetailsSection selectedClient={CLIENT} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  makePolicySummary.mockReset();
  saveFile.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});

describe('PolicyDetailsSection "Download report"', () => {
  it('makes the summary for this client, saves it and says a copy was kept', async () => {
    const blob = new Blob(['%PDF-']);
    let finish: (value: unknown) => void = () => {};
    makePolicySummary.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render();

    // One in the rail, one beside the overview's title: both make the summary.
    const [button, overviewButton] = screen.getAllByRole('button', {
      name: 'Download report',
    }) as HTMLButtonElement[];
    expect(within(screen.getByTestId('overview')).getByRole('button')).toBe(overviewButton);
    fireEvent.click(overviewButton);
    expect(makePolicySummary).toHaveBeenCalledWith('client-1');
    // Busy while the function works, so a second click cannot make a second copy.
    expect(button.disabled).toBe(true);
    expect(overviewButton.disabled).toBe(true);

    finish({ blob, fileName: 'Policy_summary_Thandi_Nkosi_2026-12-16.pdf', documentId: 'doc_1' });
    await waitFor(() =>
      expect(saveFile).toHaveBeenCalledWith(blob, 'Policy_summary_Thandi_Nkosi_2026-12-16.pdf'),
    );
    expect(toast.success).toHaveBeenCalledWith('Policy summary made', {
      description: "A copy is in Thandi Nkosi's documents.",
    });
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it('says why when the summary cannot be made, and saves nothing', async () => {
    makePolicySummary.mockRejectedValue(new Error('The summary could not be kept. Try again.'));
    render();
    fireEvent.click(screen.getAllByRole('button', { name: 'Download report' })[0]);
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The policy summary could not be made', {
        description: 'The summary could not be kept. Try again.',
      }),
    );
    expect(saveFile).not.toHaveBeenCalled();
  });
});
