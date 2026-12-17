/**
 * Proceeds on death (design: Estate planning): every policy that pays out on
 * death, across all sections, and where the money goes. The figures come from
 * the reports function, the same reckoning the policy summary's estate page
 * prints, so the screen and the PDF never disagree.
 */
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsStat,
  DsStats,
  DsState,
  ErrorState,
  Notice,
} from '../layout/page';
import { formatCurrency } from '../../../utils/currencyFormatter';
import { clientPolicyKeys } from '../../../utils/queryKeys';
import { reportsApi, type ProceedsRow } from '../../../utils/reports/reportsApi';
import { EstateDocumentsSection } from '../modules/estate-planning-fna';

const NO_BENEFICIARY = 'No beneficiary on record';

const policies = (count: number) => `${count} ${count === 1 ? 'policy' : 'policies'}`;

function PolicyName({ row }: { row: ProceedsRow }) {
  const [name, number] = row.policy.split(' · ');
  return (
    <>
      <span className="font-medium text-nw-ink">{name}</span>
      {number && <span className="ds-meta ml-1.5">{number}</span>}
    </>
  );
}

/**
 * A part paid to no one on record reads "Not captured" here: the summary's
 * "No beneficiary on record" alone, any other reason after it ("Not
 * captured: shares on record add up to 200%").
 */
function PaidTo({ row }: { row: ProceedsRow }) {
  if (row.destination !== 'none' && row.paidTo !== NO_BENEFICIARY) {
    return <span>{row.paidTo}</span>;
  }
  const why = row.paidTo === NO_BENEFICIARY ? '' : row.paidTo;
  return (
    <span className="text-nw-amber-700">
      {why ? `Not captured: ${why.charAt(0).toLowerCase()}${why.slice(1)}` : 'Not captured'}
    </span>
  );
}

interface EstateProceedsCardProps {
  clientId: string;
  /** Opens the will management view. */
  onOpenWills: () => void;
}

export function EstateProceedsCard({ clientId, onOpenWills }: EstateProceedsCardProps) {
  const query = useQuery({
    queryKey: clientPolicyKeys.proceeds(clientId),
    queryFn: () => reportsApi.proceedsOnDeath(clientId),
  });

  let body;
  if (query.isPending) {
    body = (
      <div className="flex items-center justify-center py-10">
        <Loader2 className="h-6 w-6 animate-spin text-nw-text-3" aria-label="Loading" />
      </div>
    );
  } else if (query.isError) {
    body = (
      <DsCardBody>
        <ErrorState
          title="Couldn't work out the proceeds on death"
          description="Where this client's policies pay on death could not be loaded."
          onRetry={() => void query.refetch()}
          details={query.error instanceof Error ? query.error.message : undefined}
        />
      </DsCardBody>
    );
  } else if (query.data.proceeds.length === 0) {
    body = (
      <DsState title="No policy pays out on death yet">
        Add a risk, retirement or investment policy to see where it pays.
      </DsState>
    );
  } else {
    const { totals, policyCounts, businessPurposes, proceeds, wills } = query.data;
    const unsignedEstate = totals.estate > 0 && !wills.last?.signed;
    body = (
      <DsCardBody className="space-y-4">
        <DsStats className="grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          <DsStat
            label="To beneficiaries"
            value={formatCurrency(totals.beneficiary)}
            meta={`${policies(policyCounts.beneficiary)}, outside the estate`}
          />
          <DsStat
            label="To the estate"
            value={formatCurrency(totals.estate)}
            meta={`${policies(policyCounts.estate)}, under the will`}
          />
          <DsStat
            label="Business cover"
            value={formatCurrency(totals.business)}
            meta={[
              policies(policyCounts.business),
              ...businessPurposes.map((p) => p.toLowerCase()),
            ].join(', ')}
          />
          <DsStat
            label="Not captured"
            value={formatCurrency(totals.none)}
            meta={`${policies(policyCounts.none)} not paid to anyone on record`}
          />
        </DsStats>
        {unsignedEstate && (
          <Notice
            kind="attention"
            title={`The estate receives ${formatCurrency(totals.estate)}`}
            action={
              <DsButton size="sm" onClick={onOpenWills}>
                Open wills
              </DsButton>
            }
          >
            and there is no signed will on file.
          </Notice>
        )}
        {/* Phone: one policy a row, stacked. */}
        <ul className="divide-y divide-nw-line-soft sm:hidden" aria-label="Proceeds by policy">
          {proceeds.map((row, index) => (
            <li key={`${row.policyId}-${index}`} className="space-y-0.5 py-2.5 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <PolicyName row={row} />
                </span>
                <span className="shrink-0 tabular-nums">{formatCurrency(row.amount)}</span>
              </div>
              <p className="ds-meta">
                {[row.section, row.purpose, row.share === null ? '' : `${row.share}%`]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <PaidTo row={row} />
            </li>
          ))}
          <li className="flex justify-between py-2.5 text-sm font-semibold">
            <span>Total paid on death</span>
            <span className="tabular-nums">{formatCurrency(totals.all)}</span>
          </li>
        </ul>
        <Table className="max-sm:hidden">
          <TableHeader>
            <TableRow>
              <TableHead>Policy</TableHead>
              <TableHead>Section</TableHead>
              <TableHead>Purpose</TableHead>
              <TableHead>Paid to</TableHead>
              <TableHead className="text-right">Share</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {proceeds.map((row, index) => (
              <TableRow key={`${row.policyId}-${index}`}>
                <TableCell>
                  <PolicyName row={row} />
                </TableCell>
                <TableCell>{row.section}</TableCell>
                <TableCell>{row.purpose || '–'}</TableCell>
                <TableCell>
                  <PaidTo row={row} />
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {row.share === null ? '–' : `${row.share}%`}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(row.amount)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow className="font-semibold">
              <TableCell colSpan={5}>Total paid on death</TableCell>
              <TableCell className="text-right tabular-nums">
                {formatCurrency(totals.all)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </DsCardBody>
    );
  }

  return (
    <DsCard aria-label="Proceeds on death">
      <DsCardHead
        as="h3"
        title={
          <span className="flex flex-col">
            Proceeds on death
            <span className="ds-meta font-normal">
              Every policy that pays out on death, across all sections
            </span>
          </span>
        }
      />
      {body}
    </DsCard>
  );
}

/** What the Estate planning category shows under its policies. */
export function EstatePlanningSections({
  clientId,
  clientName,
  onOpenWills,
}: EstateProceedsCardProps & { clientName: string }) {
  return (
    <>
      <EstateProceedsCard clientId={clientId} onOpenWills={onOpenWills} />
      <div className="mt-8">
        <EstateDocumentsSection clientId={clientId} clientName={clientName} />
      </div>
    </>
  );
}
