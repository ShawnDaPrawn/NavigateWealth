/**
 * The letterhead's page (?letterhead=everyday or ?letterhead=legal): the
 * firm's letterhead, blank, in either version, to download as a PDF to print
 * on or as a Word file to type a letter on. A letter composed here starts from
 * this page too.
 */
import { useRef, useState } from 'react';
import { Download, FileText, Loader2, PenLine } from 'lucide-react';
import { toast } from 'sonner';
import { printPdfPreview } from '../../../../../shared/pdf/pdfPrint';
import { DsButton, DsSegmented } from '../../../../layout/page';
import { BlankLetterhead } from '../../templates/BlankLetterhead';
import { LETTER_CSS } from '../../templates/LetterheadPdfLayout';
import {
  LETTERHEAD_VERSIONS,
  letterheadPdfTitle,
  type LetterheadVersion,
} from '../../templates/letterheadParticulars';
import { BackLink } from '../BackLink';
import { BreadcrumbTrail } from '../BreadcrumbTrail';
import { FitToWidth } from './FormPages';

interface LetterheadViewProps {
  version: LetterheadVersion;
  /** The breadcrumb's first step: the forms page. */
  rootLabel: string;
  /** May compose a letter (create forms). */
  canCompose: boolean;
  onVersion: (version: LetterheadVersion) => void;
  onCompose: () => void;
  onBack: () => void;
}

export function LetterheadView({
  version,
  rootLabel,
  canCompose,
  onVersion,
  onCompose,
  onBack,
}: LetterheadViewProps) {
  const sheets = useRef<HTMLDivElement>(null);
  const [wordBusy, setWordBusy] = useState(false);
  const chosen =
    LETTERHEAD_VERSIONS.find((option) => option.value === version) ?? LETTERHEAD_VERSIONS[0];

  const downloadPdf = () => {
    const opened = printPdfPreview({
      root: sheets.current,
      title: letterheadPdfTitle(version),
      pageSize: 'A4',
      orientation: 'portrait',
      layoutCss: LETTER_CSS,
      isLetter: true,
    });
    if (!opened) {
      toast.error('The PDF could not open', {
        description: 'Allow pop-ups for this site, then try again.',
      });
    }
  };

  const downloadWord = async () => {
    setWordBusy(true);
    try {
      const { downloadBlankLetterhead } = await import('../../templates/letterheadDocx');
      await downloadBlankLetterhead(version);
    } catch (error) {
      console.error('[LetterheadView] Word export failed:', error);
      toast.error('The Word document could not be made');
    } finally {
      setWordBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <BreadcrumbTrail trail={[{ label: rootLabel, onClick: onBack }, { label: 'Letterhead' }]} />
      <BackLink label="Back to forms" onClick={onBack} />

      {/* As on a form's page, the header wraps rather than switching to a row:
          the sheets put BASE_PDF_CSS on the screen (resources README). */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 grow basis-[18rem]">
          <h1 className="text-2xl font-semibold text-nw-ink">Letterhead</h1>
          <p className="mt-1 text-[13px] text-nw-text-3">
            The firm’s letterhead, blank: download it as a PDF to print on, or as a Word file to
            type a letter on.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCompose && (
            <DsButton className="max-sm:min-h-[44px]" onClick={onCompose}>
              <PenLine className="h-4 w-4" aria-hidden="true" />
              Compose letter
            </DsButton>
          )}
          <DsButton
            className="max-sm:min-h-[44px]"
            disabled={wordBusy}
            onClick={() => void downloadWord()}
          >
            {wordBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4" aria-hidden="true" />
            )}
            {wordBusy ? 'Preparing' : 'Download Word'}
          </DsButton>
          <DsButton variant="primary" className="max-sm:min-h-[44px]" onClick={downloadPdf}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Download PDF
          </DsButton>
        </div>
      </header>

      <section className="ds-card" aria-label="Version">
        <div className="ds-toolbar flex-wrap">
          <span className="text-sm font-medium text-nw-text-2">Version</span>
          <DsSegmented<LetterheadVersion>
            label="Version"
            className="max-sm:[&>button]:min-h-[44px]"
            value={version}
            onChange={onVersion}
            options={LETTERHEAD_VERSIONS}
          />
        </div>
        <p className="ds-card-b text-sm text-nw-text-2">{chosen.use}</p>
      </section>

      <div ref={sheets} className="rounded-lg bg-nw-paper-3 p-3 sm:p-6">
        <FitToWidth>
          <BlankLetterhead version={version} />
        </FitToWidth>
      </div>
    </div>
  );
}

export default LetterheadView;
