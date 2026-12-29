import { Notice, SoonBadge } from '../../../layout/page';
import {
  canOpenAdmin,
  staffRoleLabels,
  type StaffRole,
} from '../../../../../shared/personnel-permissions';

/**
 * Beside a role that cannot open the admin yet: what the account can do today.
 * The invite window used to promise such a colleague clients and advice tools,
 * and they landed on a client's page.
 */
export function NoAdminNotice({ role }: { role: StaffRole }) {
  if (canOpenAdmin(role)) return null;
  return (
    <Notice
      kind="attention"
      title={`A ${staffRoleLabels[role]} cannot open the admin yet.`}
      action={<SoonBadge />}
    >
      Only administrators can. The account can sign in, but there is nothing in it to work with. The
      modules chosen for it are kept for when that changes.
    </Notice>
  );
}
