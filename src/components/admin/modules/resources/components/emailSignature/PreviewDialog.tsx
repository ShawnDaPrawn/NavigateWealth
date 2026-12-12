/**
 * The full-size preview: the signature at the foot of a whole email.
 *
 * Presentational — it owns no state; everything it needs arrives as a prop.
 */
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../../../../ui/dialog';
import { DsButton } from '../../../../layout/page';
import type { SignatureData, SignatureTheme } from './signatureModel';

interface PreviewDialogProps {
  data: SignatureData;
  theme: SignatureTheme;
  copied: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  previewHtml: string;
  onCopySignature: () => void;
  onDownloadHtml: () => void;
}

export function PreviewDialog({
  data,
  theme,
  copied,
  open,
  onOpenChange,
  previewHtml,
  onCopySignature,
  onDownloadHtml,
}: PreviewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Full email preview</DialogTitle>
          <span className="ds-meta">{theme === 'dark' ? 'Dark' : 'Light'} theme</span>
        </DialogHeader>
        <div className="overflow-hidden rounded-[var(--nw-r-md)] border border-nw-line bg-white">
          <dl className="space-y-1 border-b border-nw-line-soft bg-nw-paper-3 px-5 py-3 text-xs">
            <div className="flex gap-2">
              <dt className="w-14 shrink-0 text-nw-text-3">From</dt>
              <dd className="min-w-0 truncate font-medium text-nw-ink">
                {data.fullName} &lt;{data.email || 'name@navigatewealth.co'}&gt;
              </dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-14 shrink-0 text-nw-text-3">To</dt>
              <dd className="text-nw-text-3">client@example.com</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-14 shrink-0 text-nw-text-3">Subject</dt>
              <dd className="text-nw-ink">Your financial plan review</dd>
            </div>
          </dl>
          <div className="overflow-x-auto px-6 py-6">
            <div className="mb-6 space-y-3 text-sm leading-relaxed text-nw-text">
              <p>Dear Client,</p>
              <p>
                Thank you for our meeting earlier today. I have reviewed your current financial
                portfolio and prepared an updated plan based on our discussion.
              </p>
              <p>
                Please find the updated documents attached for your review. Should you have any
                questions, please do not hesitate to contact me.
              </p>
              <p>Kind regards,</p>
            </div>
            <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <DsButton onClick={() => onOpenChange(false)}>Close</DsButton>
          <DsButton onClick={onDownloadHtml}>Download HTML</DsButton>
          <DsButton variant="primary" onClick={onCopySignature}>
            {copied ? 'Copied' : 'Copy signature'}
          </DsButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
