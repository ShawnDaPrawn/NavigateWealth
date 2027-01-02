/** Who has signed a record that was sent for signature. */
import { Link } from 'react-router';
import { formatDay, SA_TIME } from '../../../../../shared/formatting/format';
import type { Signing } from '../../../../../shared/advice-records/signing';
import { DsCard, DsCardBody, DsCardHead } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel/shell';

export function SigningCard({ signing }: { signing: Signing }) {
  const { can } = useCurrentUserPermissions();
  const waiting = signing.state === 'waiting' ? 'Waiting' : 'Did not sign';
  return (
    <DsCard>
      <DsCardHead
        title="Signatures"
        actions={
          can('esign') && (
            <Link
              to={`/admin?module=esign&envelope=${encodeURIComponent(signing.envelopeId)}`}
              className="text-[13px] font-semibold text-nw-violet underline-offset-2 hover:underline"
            >
              Open in E-Signature
            </Link>
          )
        }
      />
      <DsCardBody>
        <ul className="m-0 grid list-none gap-2 p-0 text-sm">
          {signing.people.map(({ name, state, at }, index) => (
            <li key={index} className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-semibold text-nw-ink">{name}</span>
              <span className="text-[13px] text-nw-text-3">
                {state === 'waiting'
                  ? waiting
                  : [
                      state === 'signed' ? 'Signed' : 'Declined',
                      at ? formatDay(at, SA_TIME) : '',
                    ].join(' ')}
              </span>
            </li>
          ))}
        </ul>
        {signing.decision && (
          <p className="mt-3 mb-0 border-t border-nw-line-soft pt-3 text-sm text-nw-text-2">
            “{signing.decision}”
          </p>
        )}
      </DsCardBody>
    </DsCard>
  );
}
