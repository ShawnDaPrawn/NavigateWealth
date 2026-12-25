/** What they sent: who they are, how to reach them and everything the form asked. */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { DsCard, DsCardBody, DsCardHead } from '../../../layout/page';
import { submissionFields } from '../submissionFields';
import { text } from '../submissionSummary';
import type { Submission } from '../types';
import { Fact } from './Fact';
import { getPhase2Data, Phase2DetailRenderer } from './Phase2DetailRenderer';

const LINK = 'text-nw-violet hover:underline';

export function SubmissionSent({ submission }: { submission: Submission }) {
  const [downloading, setDownloading] = useState(false);
  const { submitterName, submitterEmail, payload } = submission;
  const phone = text(payload.phone) || text(payload.cellphone) || text(payload.mobile);
  const secondStep = getPhase2Data(payload);

  const download = async () => {
    setDownloading(true);
    try {
      // pdf-lib is in a chunk of its own, so a failure to load it stops nothing else.
      const { downloadSubmissionAsPdf } = await import('./submission-pdf-generator');
      await downloadSubmissionAsPdf(submission);
      toast.success('PDF downloaded');
    } catch (error) {
      console.error('PDF generation error:', error);
      toast.error('Failed to generate PDF');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <DsCard>
      <DsCardHead
        title="What they sent"
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() => void download()}
            disabled={downloading}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloading ? 'Generating' : 'Download PDF'}
          </Button>
        }
      />
      <DsCardBody className="grid gap-5">
        <dl className="m-0 grid gap-2.5">
          {submitterName && <Fact label="Name">{submitterName}</Fact>}
          {submitterEmail && (
            <Fact label="Email">
              <a href={`mailto:${submitterEmail}`} className={LINK}>
                {submitterEmail}
              </a>
            </Fact>
          )}
          {phone && (
            <Fact label="Phone">
              <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={LINK}>
                {phone}
              </a>
            </Fact>
          )}
          {submissionFields(submission).map(({ key, label, value }) => (
            <Fact key={key} label={label}>
              {value}
            </Fact>
          ))}
        </dl>
        {secondStep && <Phase2DetailRenderer productDetails={secondStep} />}
      </DsCardBody>
    </DsCard>
  );
}
