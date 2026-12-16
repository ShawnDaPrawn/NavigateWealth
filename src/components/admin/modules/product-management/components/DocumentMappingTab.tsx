/**
 * DOCUMENT AI
 *
 * Extraction: how well AI reads policy documents (`ExtractionQualityDashboard`).
 * Renewal alerts: the renewal scanner, its own view (`?docai=renewals`).
 *
 * The benefit names each provider uses, and reading a provider's documents
 * again, moved to the provider's page (`ProviderTermsCard`); the extraction
 * view says where they went.
 *
 * @module DocumentMappingTab
 */

import { useSearchParams } from 'react-router';

import { ExtractionQualityDashboard } from './ExtractionQualityDashboard';
import { RenewalAlertScanner } from './RenewalAlertScanner';
import { Tabs, TabsContent } from '../../../../ui/tabs';
import {
  DsButton,
  SegmentedList,
  SegmentedTrigger,
  useBreadcrumbTrail,
  useUrlState,
} from '../../../layout/page';

const DOC_AI_VIEWS = ['extraction', 'renewals'] as const;
type DocAiView = (typeof DOC_AI_VIEWS)[number];

export function DocumentMappingTab() {
  // Extraction or Renewal alerts, in the address (?docai=renewals).
  const [docAiView, setDocAiView] = useUrlState<DocAiView>('docai', 'extraction', DOC_AI_VIEWS);
  const [, setSearchParams] = useSearchParams();
  useBreadcrumbTrail(
    docAiView === 'renewals'
      ? [
          { label: 'Document AI', onClick: () => setDocAiView('extraction') },
          { label: 'Renewal alerts' },
        ]
      : [{ label: 'Document AI' }],
  );

  return (
    <Tabs
      value={docAiView}
      onValueChange={(v) => setDocAiView(v as DocAiView)}
      className="flex flex-col gap-5"
    >
      <SegmentedList aria-label="Document AI views">
        <SegmentedTrigger value="extraction">Extraction</SegmentedTrigger>
        <SegmentedTrigger value="renewals">Renewal alerts</SegmentedTrigger>
      </SegmentedList>
      <TabsContent value="renewals" className="m-0 focus-visible:outline-none">
        <RenewalAlertScanner />
      </TabsContent>
      <TabsContent value="extraction" className="m-0 focus-visible:outline-none">
        <ExtractionQualityDashboard>
          <section className="ds-card overflow-hidden" aria-labelledby="docai-benefit-names">
            <div className="ds-card-h">
              <h3 id="docai-benefit-names">Benefit names</h3>
            </div>
            <div className="ds-card-b flex flex-col items-start gap-3">
              <p className="text-sm text-nw-text-2">
                The benefit names each provider uses in its documents are on that provider&apos;s
                page, under Providers. Open a provider to change them or to read its documents
                again.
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
      </TabsContent>
    </Tabs>
  );
}
