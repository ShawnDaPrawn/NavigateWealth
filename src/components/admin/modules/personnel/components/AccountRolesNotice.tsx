import { Button } from '../../../../ui/button';
import { Notice, useConfirm } from '../../../layout/page';
import { isStaffRole, staffRoleLabels } from '../../../../../shared/personnel-permissions';
import { useAccountRoles, useSetAccountRoles } from '../hooks';
import type { Personnel } from '../types';

const roleInWords = (role: string | undefined) =>
  isStaffRole(role) ? staffRoleLabels[role] : 'a client';

/**
 * Accounts from before the role was kept on them: the page shows an
 * administrator, and the server takes them for a client. Names them for the
 * super admin and puts it right when asked, since it gives somebody rights.
 */
export function AccountRolesNotice({ team }: { team: Personnel[] }) {
  const { data } = useAccountRoles(true);
  const { mutate: setRoles, isPending } = useSetAccountRoles();
  const { confirm, confirmDialog } = useConfirm();

  const wrong = (data?.details ?? [])
    .filter(({ serverRole, kvRole }) => serverRole !== undefined && serverRole !== kvRole)
    .map(({ id, email, kvRole, serverRole }) => {
      const person = team.find((member) => member.id === id);
      const name = `${person?.firstName ?? ''} ${person?.lastName ?? ''}`.trim() || email;
      return { name, here: roleInWords(kvRole), signedIn: roleInWords(serverRole) };
    });
  if (wrong.length === 0) return null;

  const ask = async () => {
    const yes = await confirm({
      title: 'Set the role on their account?',
      description: `From their next sign-in: ${wrong.map(({ name, here }) => `${name}, ${here}`).join('; ')}. An administrator can then open the admin.`,
      confirmLabel: 'Set the role',
    });
    if (yes) setRoles();
  };

  return (
    <>
      <Notice
        kind="attention"
        title="Not everybody has the role shown here when they sign in."
        action={
          <Button variant="outline" size="sm" disabled={isPending} onClick={() => void ask()}>
            {isPending ? 'Setting' : 'Set their role'}
          </Button>
        }
      >
        {wrong
          .map(({ name, here, signedIn }) => `${name}: ${here} here, ${signedIn} when signed in.`)
          .join(' ')}
      </Notice>
      {confirmDialog}
    </>
  );
}
