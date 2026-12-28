import { api } from '../../../../utils/api/client';
import { logger } from '../../../../utils/logger';
import { Application, ApplicationsResponse, StatsResponse, TabStatus } from './types';
import { ENDPOINTS, STATUS_MAP } from './constants';
import { normalizeApplication } from './utils';

interface DecisionResult {
  clientEmailed?: boolean;
}

export const applicationsApi = {
  getApplications: async (activeTab: TabStatus): Promise<Application[]> => {
    if (activeTab === 'incomplete') {
      try {
        const [draftData, inProgressData] = await Promise.all([
          api.get<ApplicationsResponse>(
            `/${ENDPOINTS.APPLICATIONS}?status=draft&sortBy=created_at&sortOrder=desc`,
          ),
          api.get<ApplicationsResponse>(
            `/${ENDPOINTS.APPLICATIONS}?status=in_progress&sortBy=created_at&sortOrder=desc`,
          ),
        ]);
        const combined = [
          ...(draftData.applications || []),
          ...(inProgressData.applications || []),
        ].map(normalizeApplication);
        combined.sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        );
        return combined;
      } catch (error) {
        logger.error('Failed to fetch incomplete applications', error);
        throw error;
      }
    }

    // "All" asks for every status (the list endpoint filters only when given one).
    const backendStatus =
      activeTab === 'all' ? null : STATUS_MAP[activeTab as keyof typeof STATUS_MAP];
    if (activeTab !== 'all' && !backendStatus) return [];

    const url = backendStatus
      ? `/${ENDPOINTS.APPLICATIONS}?status=${backendStatus}&sortBy=submitted_at&sortOrder=desc`
      : `/${ENDPOINTS.APPLICATIONS}?sortBy=submitted_at&sortOrder=desc`;

    try {
      const data = await api.get<ApplicationsResponse>(url);
      return (data.applications || []).map(normalizeApplication);
    } catch (error) {
      logger.error('Failed to fetch applications', error, { activeTab });
      throw error;
    }
  },

  getStats: async (): Promise<StatsResponse['stats']> => {
    try {
      const data = await api.get<StatsResponse>(`/${ENDPOINTS.STATS}`);
      return data.stats;
    } catch (error) {
      logger.error('Failed to fetch stats', error);
      throw error;
    }
  },

  getApplicationDetail: async (applicationId: string): Promise<Application> => {
    try {
      const data = await api.get<{ application: Application }>(
        `/${ENDPOINTS.APPLICATION_DETAIL(applicationId)}`,
      );
      return normalizeApplication(data.application);
    } catch (error) {
      logger.error('Failed to fetch application detail', error, { applicationId });
      throw error;
    }
  },

  /** Resolves to whether the client could be emailed about it. */
  approveApplication: async (applicationId: string): Promise<boolean> => {
    try {
      const result = await api.post<DecisionResult>(`/${ENDPOINTS.APPROVE(applicationId)}`);
      return result?.clientEmailed !== false;
    } catch (error) {
      logger.error('Failed to approve application', error, { applicationId });
      throw error;
    }
  },

  /** Resolves to whether the client could be emailed about it. */
  declineApplication: async (applicationId: string, reason: string): Promise<boolean> => {
    try {
      const result = await api.post<DecisionResult>(`/${ENDPOINTS.DECLINE(applicationId)}`, {
        reason,
      });
      return result?.clientEmailed !== false;
    } catch (error) {
      logger.error('Failed to decline application', error, { applicationId });
      throw error;
    }
  },

  updateApplicationData: async (
    applicationId: string,
    applicationData: Record<string, unknown>,
    amendmentNotes?: string,
  ): Promise<{ success: boolean; amendments_count: number }> => {
    try {
      const result = await api.patch<{ success: boolean; amendments_count: number }>(
        `/${ENDPOINTS.UPDATE_APPLICATION(applicationId)}`,
        { application_data: applicationData, amendment_notes: amendmentNotes },
      );
      return result;
    } catch (error) {
      logger.error('Failed to update application data', error, { applicationId });
      throw error;
    }
  },

  inviteApplicant: async (data: {
    email: string;
    firstName: string;
    lastName: string;
    cellphoneNumber?: string;
  }): Promise<{
    success: boolean;
    applicationId?: string;
    applicationNumber?: string;
    emailSent?: boolean;
    error?: string;
  }> => {
    try {
      const result = await api.post<{
        success: boolean;
        applicationId?: string;
        applicationNumber?: string;
        emailSent?: boolean;
        error?: string;
      }>(`/${ENDPOINTS.INVITE}`, data);
      return result;
    } catch (error) {
      logger.error('Failed to send application invite', error, { email: data.email });
      throw error;
    }
  },

  resendInvite: async (applicationId: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const result = await api.post<{ success: boolean; error?: string }>(
        `/${ENDPOINTS.RESEND_INVITE}`,
        { applicationId },
      );
      return result;
    } catch (error) {
      logger.error('Failed to resend application invite', error, { applicationId });
      throw error;
    }
  },
};
