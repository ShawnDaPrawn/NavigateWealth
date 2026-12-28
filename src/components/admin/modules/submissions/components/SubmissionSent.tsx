/** What they sent: who they are, how to reach them and everything the form asked. */
import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../../../ui/button';
import { quoteSections } from '../../../../../shared/quotes/quoteDetails';
import { DsCard, DsCardBody, DsCardHead } from '../../../layout/page';
import { phoneOf, submissionFields } from '../submissionFields';
import type { Submission } from '../types';
import { Fact } from './Fact';

const LINK = 'text-nw-violet hover:underline';

export function SubmissionSent({ submission }: { submission: Submission }) {
  const [downloading, setDownloading] = useState(false);
  const { submitterName, submitterEmail, payload } = submission;
  const phone = phoneOf(payload);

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
        {quoteSections(payload.productDetails).map(({ title, rows }, i) => (
          <section key={`${title}-${i}`} className="grid gap-2.5">
            <h3 className="m-0 text-sm font-semibold text-nw-ink">{title}</h3>
            <dl className="m-0 grid gap-2.5">
              {rows.map(({ label, value }, n) => (
                <Fact key={`${label}-${n}`} label={label}>
                  {value}
                </Fact>
              ))}
            </dl>
          </section>
        ))}
      </DsCardBody>
    </DsCard>
  );
}
