/** Downloads the programme on screen as a PDF, for staff and for the regulator on request. */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { DsButton } from '../../../../layout/page';
import type { RmcpConfig, RmcpVersionSummary } from '../../../../../../shared/compliance';
import { loadReportLogo } from '../report/logo';

export function DownloadProgrammeButton({
  config,
  versions = [],
  size,
}: {
  /** The version to write out: the live one, a draft, or an old version opened to read. */
  config: RmcpConfig;
  /** For the document's version history. */
  versions?: RmcpVersionSummary[];
  size?: 'sm';
}) {
  const [busy, setBusy] = useState(false);

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // The builder and jsPDF load only now, so they stay out of the main bundle.
      const [{ buildProgrammePdf, programmeFileName }, logo] = await Promise.all([
        import('./programmePdf'),
        loadReportLogo(),
      ]);
      const doc = await buildProgrammePdf(config, { versions, logo: logo ?? undefined });
      doc.save(programmeFileName(config));
    } catch {
      toast.error('The PDF could not be made. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <DsButton size={size} disabled={busy} onClick={() => void download()}>
      <Download className="size-4" aria-hidden="true" />
      {busy ? 'Preparing PDF' : 'Download PDF'}
    </DsButton>
  );
}
