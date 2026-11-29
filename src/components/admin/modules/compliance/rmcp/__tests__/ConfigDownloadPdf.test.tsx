import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { DownloadProgrammeButton } from '../config/DownloadProgrammeButton';
import { ProgrammeDocument } from '../config/ProgrammeDocument';
import { VersionStrip } from '../config/VersionStrip';
import { VERSIONS, draftConfig, liveConfig } from './ConfigHarness';

const pdf = vi.hoisted(() => ({
  save: vi.fn(),
  build: vi.fn(),
  logo: vi.fn(),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../report/logo', () => ({ loadReportLogo: pdf.logo }));
vi.mock('../config/programmePdf', async (original) => {
  const actual = await original<typeof import('../config/programmePdf')>();
  return { ...actual, buildProgrammePdf: pdf.build };
});

const downloadButton = () => screen.getByRole('button', { name: 'Download PDF' });

beforeEach(() => {
  pdf.build.mockResolvedValue({ save: pdf.save });
  pdf.logo.mockResolvedValue('data:image/png;base64,AAAA');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('DownloadProgrammeButton', () => {
  it('builds the PDF from the version on screen and saves it under its name', async () => {
    const config = liveConfig({ version: '3.2' });
    render(<DownloadProgrammeButton config={config} versions={VERSIONS} />);
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledWith('Navigate-Wealth-RMCP-v3.2.pdf'));
    expect(pdf.build).toHaveBeenCalledWith(config, {
      versions: VERSIONS,
      logo: 'data:image/png;base64,AAAA',
    });
    expect(toast.error).not.toHaveBeenCalled();
    await waitFor(() => expect(downloadButton().hasAttribute('disabled')).toBe(false));
  });

  it('names a draft as a draft, and works without a logo', async () => {
    pdf.logo.mockResolvedValue(null);
    render(<DownloadProgrammeButton config={draftConfig({ version: '3.3' })} />);
    fireEvent.click(downloadButton());
    await waitFor(() =>
      expect(pdf.save).toHaveBeenCalledWith('Navigate-Wealth-RMCP-v3.3-draft.pdf'),
    );
    expect(pdf.build.mock.calls[0][1]).toEqual({ versions: [], logo: undefined });
  });

  it('works for an old version opened to read', async () => {
    const old = liveConfig({ version: '0.9', status: 'replaced' });
    render(<DownloadProgrammeButton config={old} versions={VERSIONS} size="sm" />);
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledWith('Navigate-Wealth-RMCP-v0.9.pdf'));
    expect(pdf.build.mock.calls[0][0]).toBe(old);
  });

  it('is busy while the file is made, and ignores a second press', async () => {
    let finish: (doc: { save: typeof pdf.save }) => void = () => {};
    pdf.build.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<DownloadProgrammeButton config={liveConfig()} />);
    fireEvent.click(downloadButton());
    const busy = await screen.findByRole('button', { name: 'Preparing PDF' });
    expect(busy.hasAttribute('disabled')).toBe(true);
    fireEvent.click(busy);
    await waitFor(() => expect(pdf.build).toHaveBeenCalledTimes(1));
    finish({ save: pdf.save });
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
    expect(downloadButton()).toBeDefined();
  });

  it('shows a toast when the PDF cannot be made, and can be tried again', async () => {
    pdf.build.mockRejectedValueOnce(new Error('out of memory'));
    render(<DownloadProgrammeButton config={liveConfig()} />);
    fireEvent.click(downloadButton());
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The PDF could not be made. Try again.'),
    );
    expect(pdf.save).not.toHaveBeenCalled();
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledTimes(1));
  });
});

describe('where the button appears', () => {
  it('is in the version strip, for the version on screen', async () => {
    const draft = draftConfig({ version: '1.1' });
    render(
      <VersionStrip
        config={draft}
        live={liveConfig()}
        isDraft
        dirty={false}
        problems={[]}
        versions={VERSIONS}
        actions={<button type="button">Approve and make live</button>}
      />,
    );
    expect(screen.getByRole('button', { name: 'Approve and make live' })).toBeDefined();
    fireEvent.click(downloadButton());
    await waitFor(() =>
      expect(pdf.save).toHaveBeenCalledWith('Navigate-Wealth-RMCP-v1.1-draft.pdf'),
    );
    expect(pdf.build).toHaveBeenCalledWith(draft, expect.objectContaining({ versions: VERSIONS }));
  });

  it('is in the programme document dialog', async () => {
    const config = liveConfig({ version: '2.0' });
    render(<ProgrammeDocument config={config} versions={VERSIONS} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').textContent).toContain('Purpose and scope');
    fireEvent.click(downloadButton());
    await waitFor(() => expect(pdf.save).toHaveBeenCalledWith('Navigate-Wealth-RMCP-v2.0.pdf'));
  });
});
