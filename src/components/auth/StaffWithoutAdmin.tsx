/**
 * Shown to a colleague whose role cannot open the admin. They used to land on
 * a client's page, which thanked them for their application and said that an
 * adviser was reviewing it.
 */
import { UserCheck } from 'lucide-react';
import { useAuth } from './AuthContext';
import { Button } from '../ui/button';
import { staffRoleLabels, type StaffRole } from '../../shared/personnel-permissions';

export function StaffWithoutAdmin({ role }: { role: StaffRole }) {
  const { logout } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <section className="flex w-full max-w-md flex-col items-center gap-3 rounded-lg border bg-white p-6 text-center">
        <UserCheck aria-hidden="true" className="h-10 w-10 text-gray-500" />
        <h1 className="text-lg font-semibold text-gray-900">Your account is ready</h1>
        <p className="text-sm text-gray-600">
          You are signed in as a staff member with the role {staffRoleLabels[role]}. Only
          administrators can open the admin for now, so there is nothing here for you to use yet. If
          you need it for your work, ask the person who invited you to change your role, then sign
          in again.
        </p>
        <Button variant="outline" onClick={() => void logout()}>
          Sign out
        </Button>
      </section>
    </div>
  );
}
