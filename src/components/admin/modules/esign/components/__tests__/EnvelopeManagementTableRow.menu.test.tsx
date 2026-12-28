import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Table, TableBody } from '../../../../../ui/table';
import { TooltipProvider } from '../../../../../ui/tooltip';
import { EnvelopeManagementTableRow } from '../EnvelopeManagementTableRow';
import type { EsignEnvelope } from '../../types';

vi.mock('../../api', () => ({ esignApi: { getCertificateUrl: vi.fn() } }));

afterEach(() => cleanup());

function envelope(status: string): EsignEnvelope {
  return {
    id: 'e1',
    title: 'Record of Advice',
    status,
    created_at: '2026-11-09T00:00:00Z',
    signers: [],
  } as unknown as EsignEnvelope;
}

function renderRow(
  status: string,
  props: { portalReadOnly?: boolean; onDownload?: undefined } = {},
) {
  const handlers = {
    onRowClick: vi.fn(),
    onView: vi.fn(),
    onDownload: vi.fn(async () => undefined),
    onDelete: vi.fn(),
    onRecall: vi.fn(),
  };
  render(
    <TooltipProvider>
      <Table>
        <TableBody>
          <EnvelopeManagementTableRow envelope={envelope(status)} {...handlers} {...props} />
        </TableBody>
      </Table>
    </TooltipProvider>,
  );
  return handlers;
}

async function openMenu() {
  fireEvent.pointerDown(screen.getByRole('button', { name: /More actions/ }), {
    button: 0,
    ctrlKey: false,
  });
  await screen.findByRole('menu');
}

describe('Envelope row', () => {
  it('a pending envelope shows View details, with Recall under ⋯', async () => {
    const h = renderRow('sent');
    fireEvent.click(screen.getByRole('button', { name: 'View details' }));
    expect(h.onView).toHaveBeenCalled();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Recall/ }));
    expect(h.onRecall).toHaveBeenCalled();
  });

  it('a draft shows Continue, with Delete under ⋯', async () => {
    const h = renderRow('draft');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(h.onRowClick).toHaveBeenCalled();
    await openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }));
    expect(h.onDelete).toHaveBeenCalled();
  });

  it('a completed envelope shows Download PDF, with the certificate under ⋯', async () => {
    const h = renderRow('completed');
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(h.onDownload).toHaveBeenCalled();
    await openMenu();
    expect(screen.getByRole('menuitem', { name: /Download certificate/ })).toBeTruthy();
  });

  it("offers a client their copy and the details, and nothing of the practice's", () => {
    const h = renderRow('completed', { portalReadOnly: true });
    const names = () => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(names()).toEqual([
      'Download signed copy: Record of Advice',
      'View details: Record of Advice',
    ]);
    fireEvent.click(screen.getByRole('button', { name: /Download signed copy/ }));
    expect(h.onDownload).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /View details/ }));
    expect(h.onView).toHaveBeenCalled();
    expect(h.onRowClick).not.toHaveBeenCalled();

    cleanup();
    renderRow('completed', { portalReadOnly: true, onDownload: undefined });
    expect(names()).toEqual(['View details: Record of Advice']);
  });
});
