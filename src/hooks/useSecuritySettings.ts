import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { securityService } from '../utils/auth/securityService';
import { validatePassword } from '../utils/auth/passwordValidation';
import {
  ActivityLogEntry,
  EmailChangeRequestData,
  SecurityStatus,
  TwoFactorMethod,
  PasswordUpdateData,
} from '../utils/auth/securityTypes';

export function useSecuritySettings(userId?: string, userEmail?: string) {
  const [isLoading, setIsLoading] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [passwordData, setPasswordData] = useState<PasswordUpdateData>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [emailChangeData, setEmailChangeData] = useState<EmailChangeRequestData>({
    newEmail: '',
    currentPassword: '',
    currentEmailCode: '',
    newEmailCode: '',
  });

  const [securitySettings, setSecuritySettings] = useState<SecurityStatus>({
    twoFactorEnabled: false,
    twoFactorMethod: 'email',
    loginNotifications: true,
    passwordLastChanged: null,
    pendingEmailChange: null,
  });

  // Until this is 'ready' the settings above are placeholders, not answers.
  const [statusState, setStatusState] = useState<'loading' | 'ready' | 'failed'>('loading');

  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [activityFailed, setActivityFailed] = useState(false);

  const fetchSecurityStatus = useCallback(async () => {
    if (!userId) return;
    // A refresh that fails keeps what was read before.
    const unlessRead = (next: 'loading' | 'failed') =>
      setStatusState((current) => (current === 'ready' ? current : next));
    unlessRead('loading');
    try {
      const status = await securityService.getSecurityStatus(userId);
      setSecuritySettings((prev) => ({ ...prev, ...status }));
      setStatusState('ready');
    } catch (error) {
      console.error('❌ Failed to load security settings:', error);
      unlessRead('failed');
    }
  }, [userId]);

  const fetchActivityLogs = useCallback(async () => {
    if (!userId) return;
    setActivityLoading(true);
    try {
      setActivityLogs(await securityService.getActivityLogs(userId));
      setActivityFailed(false);
    } catch (error) {
      console.error('❌ Failed to load activity logs:', error);
      setActivityFailed(true);
    } finally {
      setActivityLoading(false);
    }
  }, [userId]);

  // Initial fetch
  useEffect(() => {
    if (userId) {
      void fetchSecurityStatus();
      void fetchActivityLogs();
    }
  }, [userId, fetchSecurityStatus, fetchActivityLogs]);

  const handlePasswordChange = (field: keyof PasswordUpdateData, value: string) => {
    setPasswordData((prev) => ({ ...prev, [field]: value }));
    setSaveSuccess(false);
  };

  const handleEmailChangeField = (field: keyof EmailChangeRequestData, value: string) => {
    setEmailChangeData((prev) => ({ ...prev, [field]: value }));
    setSaveSuccess(false);
  };

  const updatePassword = async () => {
    if (!userId) return;
    if (!passwordData.currentPassword || !passwordData.newPassword) return;

    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }

    // The rule sign-up and reset use; the server holds a new password to it.
    const { isValid, feedback } = validatePassword(passwordData.newPassword);
    if (!isValid) {
      toast.error(feedback.join('. '));
      return;
    }

    if (passwordData.currentPassword === passwordData.newPassword) {
      toast.error('New password cannot be the same as your current password');
      return;
    }

    setIsLoading(true);
    try {
      await securityService.updatePassword(
        userId,
        passwordData.currentPassword,
        passwordData.newPassword,
      );

      setPasswordData({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });

      toast.success('Password updated successfully');
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);

      // Refresh data
      void fetchActivityLogs();
      void fetchSecurityStatus();
    } catch (error) {
      console.error('❌ Failed to update password:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to update password');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleTwoFactor = async (enabled: boolean, method: TwoFactorMethod) => {
    if (!userId) return;
    setIsLoading(true);
    try {
      await securityService.toggleTwoFactor(userId, enabled, method);

      setSecuritySettings((prev) => ({
        ...prev,
        twoFactorEnabled: enabled,
        twoFactorMethod: method,
      }));

      toast.success(`Two-factor authentication ${enabled ? 'enabled' : 'disabled'}`);
      void fetchActivityLogs();
    } catch (error) {
      console.error('❌ Failed to toggle 2FA:', error);
      toast.error('Failed to toggle 2FA');
      // Revert state on failure if needed, but we're relying on fetch to sync
      void fetchSecurityStatus();
    } finally {
      setIsLoading(false);
    }
  };

  const verifyTwoFactorCode = async (code: string) => {
    if (!userId) throw new Error('User ID missing');
    return await securityService.verifyTwoFactorCode(userId, code);
  };

  const sendTwoFactorCode = async () => {
    if (!userId) throw new Error('User ID missing');
    return await securityService.sendTwoFactorCode(userId, userEmail);
  };

  const requestEmailChange = async () => {
    if (!userId || !userEmail) return null;

    const normalizedNewEmail = emailChangeData.newEmail.trim().toLowerCase();
    const normalizedCurrentEmail = userEmail.trim().toLowerCase();

    if (!normalizedNewEmail) {
      toast.error('Enter your new email address');
      return null;
    }

    if (normalizedNewEmail === normalizedCurrentEmail) {
      toast.error('New email must be different from your current email');
      return null;
    }

    if (!emailChangeData.currentPassword) {
      toast.error('Enter your current password to continue');
      return null;
    }

    setIsLoading(true);
    try {
      const result = await securityService.requestEmailChange(userId, {
        newEmail: normalizedNewEmail,
        currentPassword: emailChangeData.currentPassword,
      });

      setSecuritySettings((prev) => ({
        ...prev,
        pendingEmailChange: result.pendingEmailChange ?? null,
      }));
      setEmailChangeData((prev) => ({
        ...prev,
        currentPassword: '',
        currentEmailCode: '',
        newEmailCode: '',
      }));
      toast.success('Verification codes sent to your current and new email addresses');
      void fetchActivityLogs();
      return result;
    } catch (error) {
      console.error('❌ Failed to start email change:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to start email change');
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  const verifyEmailChange = async () => {
    if (!userId) return null;

    const pendingEmailChange = securitySettings.pendingEmailChange;
    if (!pendingEmailChange) {
      toast.error('No active email change request found');
      return null;
    }

    if (!emailChangeData.newEmailCode) {
      toast.error('Enter the code sent to your new email address');
      return null;
    }

    if (
      pendingEmailChange.requiresCurrentEmailCode &&
      !pendingEmailChange.currentEmailVerified &&
      !emailChangeData.currentEmailCode
    ) {
      toast.error('Enter the code sent to your current email address');
      return null;
    }

    setIsLoading(true);
    try {
      const result = await securityService.verifyEmailChange(userId, {
        requestId: pendingEmailChange.requestId,
        currentEmailCode: emailChangeData.currentEmailCode || undefined,
        newEmailCode: emailChangeData.newEmailCode,
      });

      setSecuritySettings((prev) => ({
        ...prev,
        pendingEmailChange: null,
      }));
      setEmailChangeData({
        newEmail: '',
        currentPassword: '',
        currentEmailCode: '',
        newEmailCode: '',
      });
      void fetchActivityLogs();
      void fetchSecurityStatus();
      return result;
    } catch (error) {
      console.error('❌ Failed to verify email change:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to verify email change');
      // Too many wrong codes end the request, and the form must not stay on it.
      void fetchSecurityStatus();
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  const resendEmailChangeCodes = async (target: 'current' | 'new' | 'both' = 'both') => {
    if (!userId) return null;
    const pendingEmailChange = securitySettings.pendingEmailChange;
    if (!pendingEmailChange) {
      toast.error('No active email change request found');
      return null;
    }

    setIsLoading(true);
    try {
      const result = await securityService.resendEmailChangeCodes(userId, {
        requestId: pendingEmailChange.requestId,
        target,
      });

      setSecuritySettings((prev) => ({
        ...prev,
        pendingEmailChange: result.pendingEmailChange ?? prev.pendingEmailChange ?? null,
      }));
      toast.success('Verification code resent');
      return result;
    } catch (error) {
      console.error('❌ Failed to resend email change codes:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to resend verification code');
      void fetchSecurityStatus();
      return null;
    } finally {
      setIsLoading(false);
    }
  };

  /** Back to the empty form. The next request replaces the one on the server. */
  const chooseAnotherEmail = () => {
    setSecuritySettings((prev) => ({ ...prev, pendingEmailChange: null }));
    setEmailChangeData({
      newEmail: '',
      currentPassword: '',
      currentEmailCode: '',
      newEmailCode: '',
    });
  };

  return {
    isLoading,
    activityLoading,
    saveSuccess,
    passwordData,
    emailChangeData,
    securitySettings,
    activityLogs,
    handlePasswordChange,
    handleEmailChangeField,
    updatePassword,
    toggleTwoFactor,
    verifyTwoFactorCode,
    sendTwoFactorCode,
    requestEmailChange,
    verifyEmailChange,
    resendEmailChangeCodes,
    chooseAnotherEmail,
    statusState,
    refreshStatus: fetchSecurityStatus,
    activityFailed,
    refreshLogs: fetchActivityLogs,
  };
}
