import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '../../../../../ui/button';
import { Notice, useConfirm } from '../../../../layout/page';
import { Input } from '../../../../../ui/input';
import { Textarea } from '../../../../../ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '../../../../../ui/card';
import { Label } from '../../../../../ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../ui/select';
import { Lock, LockOpen, KeyRound, RefreshCw, XCircle, Loader2 } from 'lucide-react';
import { Personnel } from '../../types';
import { updateProfileSchema } from '../../schema';
import { INVALID_SA_ID_MESSAGE, maskIdNumber, maskPassportNumber } from '../../identity';
import { checkSaIdNumber } from '../../../../../../shared/compliance';
import {
  useResendPersonnelInvite,
  useCancelPersonnelInvite,
  useSuspendPersonnelAccess,
  useRestorePersonnelAccess,
  useSendPersonnelPasswordReset,
  usePersonnel,
} from '../../hooks';
import { useCurrentUserPermissions } from '../../hooks/usePermissions';
import { z } from 'zod';
import { ROLE_LABELS } from '../../constants';
import { NoAdminNotice } from '../NoAdminNotice';
import { sentAgo } from './sentAgo';

type PersonnelRole = 'admin' | 'adviser' | 'paraplanner' | 'compliance';
const VALID_ROLES: PersonnelRole[] = ['admin', 'adviser', 'paraplanner', 'compliance'];

/** The profile form's id: the page header's Save submits it. */
export const PROFILE_FORM_ID = 'personnel-profile-form';

function toValidRole(role: string): PersonnelRole | undefined {
  return VALID_ROLES.includes(role as PersonnelRole) ? (role as PersonnelRole) : undefined;
}

type ProfileFormValues = z.infer<typeof updateProfileSchema>;

const IDENTITY_FIELDS = ['idNumber', 'passportNumber', 'dateOfBirth', 'nationality'] as const;

const todayIso = () => new Date().toISOString().slice(0, 10);

function ReadOnlyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{label}</p>
      <p className="text-sm text-muted-foreground">{value || 'Not recorded'}</p>
    </div>
  );
}

export interface ProfileFormState {
  dirty: boolean;
  saving: boolean;
}

interface TabProfileProps {
  selectedPersonnel: Personnel;
  /** Resolves true when the changes were saved. */
  onUpdate: (id: string, data: Partial<Personnel>) => Promise<boolean>;
  onInviteCancelled?: () => void;
  /** Lets the page header enable its Save button. */
  onFormStateChange?: (state: ProfileFormState) => void;
}

export function TabProfile({
  selectedPersonnel,
  onUpdate,
  onInviteCancelled,
  onFormStateChange,
}: TabProfileProps) {
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [suspendReason, setSuspendReason] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const { canDo, isSuperAdmin, permissions } = useCurrentUserPermissions();
  const { mutate: resendInvite, isPending: isResending } = useResendPersonnelInvite();
  const { mutate: cancelInvite, isPending: isCancelling } = useCancelPersonnelInvite();
  const { mutate: suspendAccess, isPending: isSuspending } = useSuspendPersonnelAccess();
  const { mutate: restoreAccess, isPending: isRestoring } = useRestorePersonnelAccess();
  const { mutate: sendReset, isPending: isSendingReset } = useSendPersonnelPasswordReset();

  const { data: allPersonnel = [] } = usePersonnel();
  // Anyone active (or suspended) other than this person can be their manager.
  const managerOptions = allPersonnel.filter(
    (p) => p.id !== selectedPersonnel.id && p.status !== 'pending',
  );
  const fullName = `${selectedPersonnel.firstName} ${selectedPersonnel.lastName}`.trim();
  const isSelf = permissions?.personnelId === selectedPersonnel.id;
  // Only a super admin may act on a super admin account (the server agrees).
  const targetProtected = selectedPersonnel.role === 'super_admin' && !isSuperAdmin;
  const isPending = selectedPersonnel.status === 'pending';
  const isSuspended = selectedPersonnel.status === 'suspended';
  const canSuspend = canDo('personnel', 'delete') && !isSelf && !targetProtected && !isPending;
  // Not for your own account: the server checks your current password for a
  // self-reset, so this admin action would fail. Security settings covers it.
  const canReset =
    canDo('personnel', 'edit') && !isSelf && !targetProtected && !isPending && !isSuspended;
  // Identity details are personal information. The people who may change a
  // staff profile (the server agrees) get the fields; anyone else who can open
  // this page sees them read-only, with the ID and passport numbers masked.
  const canEditIdentity = isSelf || (canDo('personnel', 'edit') && !targetProtected);

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    watch,
    getValues,
    setError,
    clearErrors,
    formState: { isDirty, isSubmitting, errors, dirtyFields },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      role: toValidRole(selectedPersonnel.role),
      phone: selectedPersonnel.phone || '',
      jobTitle: selectedPersonnel.jobTitle || '',
      managerId: selectedPersonnel.managerId || 'none',
      idNumber: selectedPersonnel.idNumber || '',
      passportNumber: selectedPersonnel.passportNumber || '',
      dateOfBirth: selectedPersonnel.dateOfBirth || '',
      nationality: selectedPersonnel.nationality || '',
    },
  });

  // Reset the form when a different person opens or their saved profile
  // fields change — not on every refetch of the same record (a status change
  // after suspending must not wipe unsaved edits).
  const {
    id: personId,
    role,
    phone,
    jobTitle,
    managerId,
    idNumber,
    passportNumber,
    dateOfBirth,
    nationality,
  } = selectedPersonnel;
  useEffect(() => {
    reset({
      role: toValidRole(role),
      phone: phone || '',
      jobTitle: jobTitle || '',
      managerId: managerId || 'none',
      idNumber: idNumber || '',
      passportNumber: passportNumber || '',
      dateOfBirth: dateOfBirth || '',
      nationality: nationality || '',
    });
  }, [
    personId,
    role,
    phone,
    jobTitle,
    managerId,
    idNumber,
    passportNumber,
    dateOfBirth,
    nationality,
    reset,
  ]);

  useEffect(() => {
    onFormStateChange?.({ dirty: isDirty, saving: isSubmitting });
  }, [isDirty, isSubmitting, onFormStateChange]);

  // Leaving the tab takes its unsaved state with it.
  useEffect(() => () => onFormStateChange?.({ dirty: false, saving: false }), [onFormStateChange]);

  const onSubmit = async (data: ProfileFormValues) => {
    // Identity details go only when this person may change them and did, so
    // an unrelated save can never blank a value this screen was not shown.
    const {
      idNumber: _id,
      passportNumber: _pp,
      dateOfBirth: _dob,
      nationality: _nat,
      ...rest
    } = data;
    const identity: Partial<Pick<ProfileFormValues, (typeof IDENTITY_FIELDS)[number]>> = {};
    if (canEditIdentity) {
      for (const field of IDENTITY_FIELDS) {
        if (dirtyFields[field]) identity[field] = (data[field] ?? '').trim();
      }
      if (identity.idNumber) identity.idNumber = identity.idNumber.replace(/\s+/g, '');
    }
    const payload = {
      ...rest,
      ...identity,
      // Clean up 'none' managerId
      managerId: data.managerId === 'none' ? null : data.managerId,
    };

    const saved = await onUpdate(selectedPersonnel.id, payload);
    // Saved values become the new baseline; a failed save keeps the edits.
    if (saved) reset(data);
  };

  const handleCancelInvite = async () => {
    const ok = await confirm({
      title: 'Cancel this invitation?',
      description: `Cancel the invitation for ${fullName} (${selectedPersonnel.email})? This removes their account and any pre-configured permissions. This cannot be undone.`,
      confirmLabel: 'Cancel invitation',
      cancelLabel: 'Keep invitation',
      destructive: true,
    });
    if (!ok) return;
    cancelInvite(selectedPersonnel.id, { onSuccess: () => onInviteCancelled?.() });
  };

  const handleRestore = async () => {
    const ok = await confirm({
      title: 'Restore access?',
      description: `${fullName} will be able to sign in again.`,
      confirmLabel: 'Restore access',
    });
    if (!ok) return;
    restoreAccess(selectedPersonnel.id);
  };

  const submitSuspend = () => {
    suspendAccess(
      { id: selectedPersonnel.id, reason: suspendReason },
      {
        onSuccess: () => {
          setSuspendOpen(false);
          setSuspendReason('');
        },
      },
    );
  };

  /**
   * On leaving the ID number: say so if it is not well formed and, when it is,
   * fill the date of birth it carries if that field is still empty. A well
   * formed number is not a verified one: nothing here asks Home Affairs.
   */
  const checkIdNumber = () => {
    const value = (getValues('idNumber') ?? '').replace(/\s+/g, '');
    if (!value) {
      clearErrors('idNumber');
      return;
    }
    const check = checkSaIdNumber(value);
    if (!check.valid) {
      setError('idNumber', { type: 'validate', message: INVALID_SA_ID_MESSAGE });
      return;
    }
    clearErrors('idNumber');
    if (check.dob && !(getValues('dateOfBirth') ?? '').trim()) {
      setValue('dateOfBirth', check.dob, { shouldDirty: true, shouldValidate: true });
    }
  };
  const idNumberField = register('idNumber');

  const roleValue = watch('role');
  const managerValue = watch('managerId');

  return (
    <form id={PROFILE_FORM_ID} onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {/* ── Pending invite ───────────────────────────────────────── */}
      {isPending && (
        <Notice
          kind="attention"
          title={`Invitation pending${
            selectedPersonnel.invitedAt ? ` — sent ${sentAgo(selectedPersonnel.invitedAt)}` : ''
          }.`}
          action={
            <span className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 bg-white text-xs"
                disabled={isResending || isCancelling}
                onClick={() => resendInvite(selectedPersonnel.id)}
              >
                {isResending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isResending ? 'Sending' : 'Resend invitation'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 border-red-200 bg-white text-xs text-red-700 hover:bg-red-50"
                disabled={isResending || isCancelling}
                onClick={() => void handleCancelInvite()}
              >
                {isCancelling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isCancelling ? 'Cancelling' : 'Cancel invitation'}
              </Button>
            </span>
          }
        >
          They haven&apos;t set up their account yet.
        </Notice>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Access control</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="personnel-role">System role</Label>
              <Select
                value={roleValue}
                onValueChange={(val) =>
                  setValue('role', val as PersonnelRole, { shouldDirty: true })
                }
              >
                <SelectTrigger id="personnel-role">
                  <SelectValue placeholder={ROLE_LABELS[selectedPersonnel.role]} />
                </SelectTrigger>
                <SelectContent>
                  {VALID_ROLES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {ROLE_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="personnel-manager">Reporting manager</Label>
              <Select
                value={managerValue || 'none'}
                onValueChange={(val) => setValue('managerId', val, { shouldDirty: true })}
              >
                <SelectTrigger id="personnel-manager">
                  <SelectValue placeholder="Select manager" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {managerOptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {`${p.firstName} ${p.lastName}`.trim() || p.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {roleValue && <NoAdminNotice role={roleValue} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Personal details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="personnel-phone">Phone</Label>
              <Input id="personnel-phone" {...register('phone')} placeholder="+27..." />
            </div>
            <div className="space-y-2">
              <Label htmlFor="personnel-job-title">Job title</Label>
              <Input
                id="personnel-job-title"
                {...register('jobTitle')}
                placeholder="Senior Adviser"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Identity</CardTitle>
          <p className="text-sm text-muted-foreground">
            Used to screen staff against sanctions and politically exposed person lists (FIC
            Directive 8). Someone has a South African ID number or a passport number. Nothing here
            is checked with Home Affairs: enter the details from the person&apos;s own document.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {canEditIdentity ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="personnel-id-number">South African ID number</Label>
                <Input
                  id="personnel-id-number"
                  {...idNumberField}
                  onBlur={(event) => {
                    void idNumberField.onBlur(event);
                    checkIdNumber();
                  }}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={16}
                  placeholder="13 digits"
                  aria-invalid={errors.idNumber ? true : undefined}
                  aria-describedby={errors.idNumber ? 'personnel-id-number-error' : undefined}
                />
                {errors.idNumber?.message && (
                  <p id="personnel-id-number-error" role="alert" className="text-xs text-red-700">
                    {errors.idNumber.message}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="personnel-passport-number">Passport number</Label>
                <Input
                  id="personnel-passport-number"
                  {...register('passportNumber')}
                  autoComplete="off"
                  maxLength={30}
                  placeholder="If there is no South African ID"
                  aria-invalid={errors.passportNumber ? true : undefined}
                />
                {errors.passportNumber?.message && (
                  <p role="alert" className="text-xs text-red-700">
                    {errors.passportNumber.message}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="personnel-date-of-birth">Date of birth</Label>
                <Input
                  id="personnel-date-of-birth"
                  type="date"
                  max={todayIso()}
                  {...register('dateOfBirth')}
                  aria-invalid={errors.dateOfBirth ? true : undefined}
                />
                {errors.dateOfBirth?.message ? (
                  <p role="alert" className="text-xs text-red-700">
                    {errors.dateOfBirth.message}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Filled in from a valid ID number when this is empty.
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="personnel-nationality">Nationality</Label>
                <Input
                  id="personnel-nationality"
                  {...register('nationality')}
                  maxLength={80}
                  placeholder="South African"
                  aria-invalid={errors.nationality ? true : undefined}
                />
                {errors.nationality?.message && (
                  <p role="alert" className="text-xs text-red-700">
                    {errors.nationality.message}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <ReadOnlyValue
                label="South African ID number"
                value={maskIdNumber(selectedPersonnel.idNumber)}
              />
              <ReadOnlyValue
                label="Passport number"
                value={maskPassportNumber(selectedPersonnel.passportNumber)}
              />
              <ReadOnlyValue label="Date of birth" value={selectedPersonnel.dateOfBirth ?? ''} />
              <ReadOnlyValue label="Nationality" value={selectedPersonnel.nationality ?? ''} />
            </div>
          )}
        </CardContent>
      </Card>

      {(canSuspend || canReset) && (
        <div className="flex flex-col gap-2 pt-2 sm:flex-row">
          {canSuspend &&
            (isSuspended ? (
              <Button
                type="button"
                variant="outline"
                className="sm:flex-1"
                disabled={isRestoring}
                onClick={() => void handleRestore()}
              >
                <LockOpen className="h-4 w-4" aria-hidden="true" />
                {isRestoring ? 'Restoring' : 'Restore access'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="border-red-200 text-red-700 hover:bg-red-50 sm:flex-1"
                onClick={() => setSuspendOpen(true)}
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Suspend user access
              </Button>
            ))}
          {canReset && (
            <Button
              type="button"
              variant="outline"
              className="sm:flex-1"
              onClick={() => setResetOpen(true)}
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              Reset password
            </Button>
          )}
        </div>
      )}

      {/* ── Suspend ─────────────────────────────────────────────── */}
      <Dialog
        open={suspendOpen}
        onOpenChange={(open) => {
          if (!isSuspending) setSuspendOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Suspend user access</DialogTitle>
            <DialogDescription>
              {fullName} won't be able to sign in until access is restored. Their clients stay
              assigned to them.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="suspend-reason">Reason</Label>
            <Textarea
              id="suspend-reason"
              value={suspendReason}
              maxLength={1000}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Why is access being suspended?"
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSuspending}
              onClick={() => setSuspendOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={isSuspending}
              onClick={submitSuspend}
            >
              {isSuspending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isSuspending ? 'Suspending' : 'Suspend access'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Reset password ──────────────────────────────────────── */}
      <Dialog
        open={resetOpen}
        onOpenChange={(open) => {
          if (!isSendingReset) setResetOpen(open);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Send {fullName} a password reset link at {selectedPersonnel.email}? Their current
              password stops working and they are signed out until they choose a new one.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSendingReset}
              onClick={() => setResetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSendingReset}
              onClick={() =>
                sendReset(
                  { id: selectedPersonnel.id, email: selectedPersonnel.email },
                  { onSuccess: () => setResetOpen(false) },
                )
              }
            >
              {isSendingReset && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isSendingReset ? 'Sending' : 'Send reset link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {confirmDialog}
    </form>
  );
}
