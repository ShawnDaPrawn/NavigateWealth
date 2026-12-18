import { LegalDocumentDialog, useLegalDocumentViewer } from '../shared/LegalDocumentViewer';

type LegalFooterLink = {
  label: string;
  slug: string;
};

const TOP_LINKS: LegalFooterLink[] = [
  { label: 'Regulatory Disclosures', slug: 'fais-disclosure' },
  { label: 'Terms & Conditions', slug: 'legal-conditions' },
];

const BOTTOM_LINKS: LegalFooterLink[] = [
  { label: 'Privacy Policy', slug: 'privacy-notice' },
  { label: 'Cookie Policy', slug: 'cookie-policy' },
  { label: 'Complaints Procedure', slug: 'complaints-procedure' },
  { label: 'FAIS Conflict of Interest Policy', slug: 'conflict-of-interest' },
];

export function DashboardFooter() {
  const currentYear = new Date().getFullYear();
  const legalViewer = useLegalDocumentViewer();

  const renderLegalLink = ({ label, slug }: LegalFooterLink) => {
    const isLoading = legalViewer.loadingSlug === slug;

    return (
      <button
        key={slug}
        type="button"
        onClick={() => legalViewer.openDocument(slug)}
        disabled={isLoading}
        className="inline-flex min-h-[44px] items-center text-[12px] font-medium text-[#3d4556] underline-offset-2 transition-colors hover:text-[#6d28d9] hover:underline disabled:cursor-wait disabled:opacity-80 sm:min-h-8"
      >
        {isLoading ? 'Loading' : label}
      </button>
    );
  };

  // The design's footer (`.foot`): a quiet line on paper under the page. The
  // licence line and every legal document stay, as they were.
  return (
    <>
      <footer className="mx-auto mt-auto w-full max-w-[1264px] bg-[#f6f4ef] px-4 sm:px-8">
        {/* The rule spans the content column, not the padding around it. */}
        <div className="flex flex-col gap-3 border-t border-[#e2ddd3] pt-5 pb-8 text-[12px] leading-[18px] text-[#5e6676]">
          <p>
            <strong className="font-semibold text-[#2f3747]">Regulatory Information:</strong>{' '}
            Wealthfront (Pty) Ltd, trading as "Navigate Wealth" is an authorized Financial Services
            Provider (FSP 54606) regulated by the Financial Sector Conduct Authority (FSCA). All
            investment products are subject to investment risk, including possible loss of principal
            amount invested. Past performance is not indicative of future performance. Please refer
            to our full risk disclosure and terms of service for complete details.
          </p>
          <nav aria-label="Legal" className="flex flex-wrap gap-x-4">
            {[...TOP_LINKS, ...BOTTOM_LINKS].map(renderLegalLink)}
          </nav>
          <p>&copy; {currentYear} Navigate Wealth. All rights reserved.</p>
        </div>
      </footer>

      <LegalDocumentDialog
        open={legalViewer.viewerOpen}
        onOpenChange={legalViewer.setViewerOpen}
        document={legalViewer.viewerDocument}
      />
    </>
  );
}
