/**
 * Inbox › Reading accuracy (design PM-Map: "Sits beside the work it
 * measures"): how well AI reads policy documents, the quality figures that
 * were Document AI's Extraction view (`ExtractionQualityDashboard`). Beside
 * them, where the benefit names each provider uses now live: on that
 * provider's page.
 */
import { useSearchParams } from 'react-router';

import { DsButton } from '../../../layout/page';
import { ExtractionQualityDashboard } from '../components/ExtractionQualityDashboard';

export function ReadingAccuracy() {
  const [, setSearchParams] = useSearchParams();
  return (
    <ExtractionQualityDashboard>
      <section className="ds-card overflow-hidden" aria-labelledby="accuracy-benefit-names">
        <div className="ds-card-h">
          <h3 id="accuracy-benefit-names">Benefit names</h3>
        </div>
        <div className="ds-card-b flex flex-col items-start gap-3">
          <p className="text-sm text-nw-text-2">
            The benefit names each provider uses in its documents are on that provider&apos;s page,
            under Providers. Open a provider to change them or to read its documents again.
          </p>
          <DsButton
            size="sm"
            onClick={() => setSearchParams(new URLSearchParams({ tab: 'providers' }))}
          >
            Open Providers
          </DsButton>
        </div>
      </section>
    </ExtractionQualityDashboard>
  );
}
