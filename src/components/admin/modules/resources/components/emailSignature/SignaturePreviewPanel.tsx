/**
 * The right column: the live preview, the ways to take the signature away
 * (copy, image, HTML file), and the HTML source.
 *
 * Presentational — it owns no state; everything it needs arrives as a prop.
 */
import type { Dispatch, SetStateAction } from 'react';
import { DsButton } from '../../../../layout/page';
import type { SignatureTheme } from './signatureModel';

interface SignaturePreviewPanelProps {
  theme: SignatureTheme;
  copied: boolean;
  imageBusy: boolean;
  showSource: boolean;
  setShowSource: Dispatch<SetStateAction<boolean>>;
  /** The preview's HTML: the logo loads from the admin's own origin. */
  previewHtml: string;
  /** The HTML a recipient gets, shown as source. */
  exportHtml: string;
  onCopySignature: () => void;
  onCopySource: () => void;
  onDownloadHtml: () => void;
  onDownloadImage: () => void;
  onFullPreview: () => void;
  isReady: boolean;
}

export function SignaturePreviewPanel({
  theme,
  copied,
  imageBusy,
  showSource,
  setShowSource,
  previewHtml,
  exportHtml,
  onCopySignature,
  onCopySource,
  onDownloadHtml,
  onDownloadImage,
  onFullPreview,
  isReady,
}: SignaturePreviewPanelProps) {
  return (
    <div className="min-w-0">
      <div className="space-y-4 xl:sticky xl:top-4">
        <section className="ds-card overflow-hidden">
          <div className="ds-card-h flex-wrap">
            <div>
              <h3>Preview</h3>
              <span className="ds-meta">{theme === 'dark' ? 'Dark' : 'Light'} theme</span>
            </div>
            <DsButton size="sm" variant="ghost" onClick={onFullPreview} disabled={!isReady}>
              Full email preview
            </DsButton>
          </div>

          <div className="bg-nw-paper-3 p-4 sm:p-6">
            {isReady ? (
              <div className="overflow-x-auto rounded-[var(--nw-r-md)] border border-nw-line bg-white p-5 sm:p-6">
                <p className="mb-5 text-[13px] leading-relaxed text-nw-text-3">Kind regards,</p>
                <div
                  data-testid="signature-preview"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              </div>
            ) : (
              <div className="rounded-[var(--nw-r-md)] border border-dashed border-nw-line px-6 py-16 text-center">
                <span className="ds-meta">Enter a name to see the signature</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-nw-line-soft px-4 py-3 sm:px-5">
            <DsButton size="sm" variant="primary" onClick={onCopySignature} disabled={!isReady}>
              {copied ? 'Copied' : 'Copy signature'}
            </DsButton>
            <DsButton
              size="sm"
              onClick={onDownloadImage}
              disabled={!isReady || imageBusy}
              title="A PNG at twice screen resolution. Links are not clickable in an image."
            >
              {imageBusy ? 'Creating image' : 'Download image'}
            </DsButton>
            <DsButton size="sm" onClick={onDownloadHtml} disabled={!isReady}>
              Download HTML
            </DsButton>
          </div>
        </section>

        <section className="ds-card overflow-hidden">
          <button
            type="button"
            aria-expanded={showSource}
            className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-nw-paper"
            onClick={() => setShowSource((open) => !open)}
          >
            <span className="text-[13px] font-medium text-nw-text-2">HTML source</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 14 14"
              fill="none"
              aria-hidden="true"
              className={`text-nw-text-3 transition-transform ${showSource ? 'rotate-180' : ''}`}
            >
              <path
                d="M3.5 5.25L7 8.75L10.5 5.25"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          {showSource && (
            <div className="space-y-2 px-4 pb-4">
              <pre className="max-h-56 overflow-auto rounded-[var(--nw-r-md)] bg-nw-ink p-4 font-mono text-[10.5px] leading-relaxed whitespace-pre-wrap break-all text-[var(--nw-on-dark)]">
                {exportHtml}
              </pre>
              <DsButton size="sm" onClick={onCopySource} disabled={!isReady}>
                Copy HTML source
              </DsButton>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
