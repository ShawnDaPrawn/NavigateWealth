/**
 * Personnel Mutation Hooks
 * Navigate Wealth Admin Dashboard
 *
 * React Query mutation hooks for personnel create, update, and delete operations.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { ComplianceDocumentType } from '../api';
import { personnelApi } from '../api';
import { QUERY_GC_TIME, QUERY_STALE_TIME } from '../constants';
import { permissionKeys } from './usePermissions';
import { personnelKeys } from './usePersonnel';
import type {
  InvitePersonnelInput,
  UpdatePersonnelInput,
  AddPersonnelDocumentInput,
  SuperAdminProfile,
  ModuleAccess,
  Personnel,
} from '../types';
import type { AdminModule } from '../../../layout/types';

async function grantInitialAccess(personnelId: string, selected?: AdminModule[]) {
  if (!personnelId || !selected?.length) return;
  const modules: Partial<Record<AdminModule, ModuleAccess>> = {};
  for (const module of selected) modules[module] = { access: true, capabilities: ['view'] };
  try {
    await personnelApi.updatePermissions({ personnelId, modules, expectedUpdatedAt: null });
  } catch {
    // The account already exists. Never retry account creation to repair a grant.
    toast.warning('Initial permissions could not be saved. Review the Permissions tab.');
  }
}

/**
 * Hook to invite a new personnel member
 *
 * Invalidates all personnel list queries on success.
 * When `initialModuleAccess` is provided, sets initial permissions
 * for the new user after creation.
 *
 * @returns React Query mutation result
 */
export function useInvitePersonnel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: InvitePersonnelInput & { initialModuleAccess?: AdminModule[] }) => {
      const { initialModuleAccess, ...inviteInput } = input;
      const result = await personnelApi.invite(inviteInput);

      await grantInitialAccess(result?.id, initialModuleAccess);
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      queryClient.invalidateQueries({ queryKey: [...permissionKeys.all, 'all'] }); // their first modules
      toast.success('Personnel invited successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to invite personnel:', error);
      toast.error(`Failed to invite personnel: ${error.message}`);
    },
  });
}

/**
 * Hook to create a personnel account directly (without sending an invite email).
 *
 * Creates the auth user immediately, generates a password-recovery link,
 * and optionally sets initial module permissions — all in a single flow.
 *
 * The returned mutation result includes the new `Personnel` profile and a
 * `recoveryLink` string that the admin can share with the new user.
 *
 * @returns React Query mutation result with `{ profile, recoveryLink }`
 */
export function useCreatePersonnelAccount() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      input: InvitePersonnelInput & { initialModuleAccess?: AdminModule[] },
    ): Promise<{ profile: Personnel; recoveryLink: string | null }> => {
      const { initialModuleAccess, ...createInput } = input;
      const result = await personnelApi.createAccount(createInput);

      await grantInitialAccess(result.profile?.id, initialModuleAccess);
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      queryClient.invalidateQueries({ queryKey: [...permissionKeys.all, 'all'] }); // their first modules
      toast.success('Personnel account created successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to create personnel account:', error);
      toast.error(`Failed to create account: ${error.message}`);
    },
  });
}

/**
 * Hook to update personnel information
 *
 * Invalidates all personnel queries on success.
 *
 * @returns React Query mutation result
 *
 * @example
 * ```tsx
 * const { mutate: updatePersonnel, isPending } = useUpdatePersonnel();
 *
 * updatePersonnel({
 *   id: '123',
 *   phone: '+27123456789',
 *   jobTitle: 'Senior Adviser',
 * });
 * ```
 */
export function useUpdatePersonnel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: UpdatePersonnelInput) => {
      const { id, ...updates } = input;
      return personnelApi.update(id, updates);
    },
    onSuccess: (_data, variables) => {
      // Invalidate all lists
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });

      // Invalidate specific detail
      queryClient.invalidateQueries({ queryKey: personnelKeys.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: permissionKeys.me() }); // one's own name in the frame

      toast.success('Personnel updated successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to update personnel:', error);
      toast.error(`Failed to update personnel: ${error.message}`);
    },
  });
}

/**
 * Hook to delete a personnel member
 *
 * Invalidates all personnel queries on success.
 *
 * @returns React Query mutation result
 *
 * @example
 * ```tsx
 * const { mutate: deletePersonnel, isPending } = useDeletePersonnel();
 *
 * deletePersonnel('123');
 * ```
 */
export function useDeletePersonnel() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      return personnelApi.delete(id);
    },
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      queryClient.removeQueries({ queryKey: personnelKeys.detail(id) });
      toast.success('Personnel deleted successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to delete personnel:', error);
      toast.error(`Failed to delete personnel: ${error.message}`);
    },
  });
}

/**
 * Hook to add a document to a personnel member
 *
 * Invalidates personnel detail query on success.
 *
 * @returns React Query mutation result
 *
 * @example
 * ```tsx
 * const { mutate: addDocument, isPending } = useAddPersonnelDocument();
 *
 * addDocument({
 *   personnelId: '123',
 *   name: 'RE5 Certificate.pdf',
 *   type: 're5',
 *   url: 'https://...',
 * });
 * ```
 */
export function useAddPersonnelDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: AddPersonnelDocumentInput) => {
      return personnelApi.addDocument(input);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: personnelKeys.detail(variables.personnelId),
      });
      toast.success('Document uploaded successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to upload document:', error);
      toast.error(`Failed to upload document: ${error.message}`);
    },
  });
}

/**
 * Hook to resend an invitation to a pending personnel member
 *
 * Invalidates all personnel list queries on success.
 *
 * @returns React Query mutation result
 */
export function useResendPersonnelInvite() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (personnelId: string) => {
      return personnelApi.resendInvite(personnelId);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      toast.success(`Invitation resent to ${data.email}`);
    },
    onError: (error: Error) => {
      console.error('Failed to resend invitation:', error);
      toast.error(`Failed to resend invitation: ${error.message}`);
      // Refused when it was opened in the meantime: show them as they are now.
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
    },
  });
}

/**
 * Hook to cancel a pending personnel invitation
 *
 * Removes the auth user and KV profile.
 * Invalidates all personnel list queries on success.
 *
 * @returns React Query mutation result
 */
export function useCancelPersonnelInvite() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (personnelId: string) => {
      return personnelApi.cancelInvite(personnelId);
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      toast.success(`Invitation for ${data.email} has been cancelled`);
    },
    onError: (error: Error) => {
      console.error('Failed to cancel invitation:', error);
      toast.error(`Failed to cancel invitation: ${error.message}`);
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
    },
  });
}

/** Suspend a staff member's sign-in (with a reason). */
export function useSuspendPersonnelAccess() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) =>
      personnelApi.suspendAccess(id, reason),
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      queryClient.invalidateQueries({ queryKey: personnelKeys.detail(variables.id) });
      toast.success('Access suspended');
    },
    onError: (error: Error) => {
      toast.error(`Could not suspend access: ${error.message}`);
    },
  });
}

/** Restore a suspended staff member's sign-in. */
export function useRestorePersonnelAccess() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => personnelApi.restoreAccess(id),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      queryClient.invalidateQueries({ queryKey: personnelKeys.detail(id) });
      toast.success('Access restored');
    },
    onError: (error: Error) => {
      toast.error(`Could not restore access: ${error.message}`);
    },
  });
}

/** Email a staff member a single-use password reset link. */
export function useSendPersonnelPasswordReset() {
  return useMutation({
    mutationFn: async ({ id }: { id: string; email: string }) => personnelApi.sendPasswordReset(id),
    onSuccess: (_data, variables) => {
      toast.success(`Reset link sent to ${variables.email}`);
    },
    onError: (error: Error) => {
      toast.error(`Could not send the reset link: ${error.message}`);
    },
  });
}

/** Upload a compliance document file for a staff member. */
export function useUploadPersonnelDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      personnelId,
      file,
      name,
      type,
    }: {
      personnelId: string;
      file: File;
      name: string;
      type: ComplianceDocumentType;
    }) => personnelApi.uploadDocument(personnelId, file, { name, type }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.lists() });
      toast.success('Document uploaded');
    },
    onError: (error: Error) => {
      toast.error(`Could not upload the document: ${error.message}`);
    },
  });
}

/** Move clients between staff members (Client book › Bulk reassign). */
export function useReassignPersonnelClients() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      fromId,
      toId,
      clientIds,
    }: {
      fromId: string;
      toId: string;
      clientIds: string[];
    }) => personnelApi.reassignClients(fromId, toId, clientIds),
    onSuccess: (result, variables) => {
      queryClient.invalidateQueries({ queryKey: personnelKeys.clients(variables.fromId) });
      queryClient.invalidateQueries({ queryKey: personnelKeys.clients(variables.toId) });
      const moved = result.reassigned.length;
      const skipped = result.skipped.length;
      toast.success(`Reassigned ${moved} ${moved === 1 ? 'client' : 'clients'}`, {
        description:
          skipped > 0
            ? `${skipped} ${skipped === 1 ? 'was' : 'were'} not moved: no longer assigned here.`
            : undefined,
      });
    },
    onError: (error: Error, variables) => {
      // A large book moves in batches, so some clients may have moved already.
      queryClient.invalidateQueries({ queryKey: personnelKeys.clients(variables.fromId) });
      queryClient.invalidateQueries({ queryKey: personnelKeys.clients(variables.toId) });
      toast.error(`Could not reassign clients: ${error.message}`);
    },
  });
}

/**
 * Hook to update super admin profile
 *
 * Invalidates super admin query on success.
 *
 * @returns React Query mutation result
 *
 * @example
 * ```tsx
 * const { mutate: updateSuperAdmin, isPending } = useUpdateSuperAdmin();
 *
 * updateSuperAdmin({
 *   phone: '+27123456789',
 *   company: 'Navigate Wealth',
 * });
 * ```
 */
export function useUpdateSuperAdmin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (updates: Partial<SuperAdminProfile>) => {
      return personnelApi.updateSuperAdmin(updates);
    },
    onSuccess: () => {
      // The same record stands in the staff list, and its name in the frame.
      for (const queryKey of [
        personnelKeys.superAdmin(),
        personnelKeys.lists(),
        permissionKeys.me(),
      ]) {
        queryClient.invalidateQueries({ queryKey });
      }
      toast.success('Super admin profile updated successfully');
    },
    onError: (error: Error) => {
      console.error('Failed to update super admin:', error);
      toast.error(`Failed to update super admin: ${error.message}`);
    },
  });
}

const accountRolesKey = [...personnelKeys.all, 'account-roles'] as const;

/**
 * What the server takes each colleague for when they sign in, beside the role
 * on their page. A super admin's question; nothing is changed by it.
 */
export function useAccountRoles(enabled: boolean) {
  return useQuery({
    queryKey: accountRolesKey,
    queryFn: () => personnelApi.backfillAuthRoles(true),
    staleTime: QUERY_STALE_TIME,
    gcTime: QUERY_GC_TIME,
    retry: false,
    enabled,
  });
}

/** Puts the role on a colleague's page on the account they sign in with. */
export function useSetAccountRoles() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => personnelApi.backfillAuthRoles(false),
    onSuccess: ({ updated, errors }) => {
      queryClient.invalidateQueries({ queryKey: accountRolesKey });
      if (errors > 0) {
        toast.error(
          `The role could not be set on ${errors === 1 ? '1 account' : `${errors} accounts`}. Try again.`,
        );
      } else {
        toast.success(
          updated === 1 ? 'The role is on the account' : 'The roles are on the accounts',
        );
      }
    },
    onError: (error: Error) => {
      console.error('Failed to set the roles on the accounts:', error);
      toast.error(`The roles could not be set: ${error.message}`);
    },
  });
}
