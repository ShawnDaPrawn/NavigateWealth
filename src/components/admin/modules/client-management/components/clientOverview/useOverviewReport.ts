/**
 * "Download PDF" of a client's overview: has the server write the report and
 * saves it, and says so when there is none to save.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { policySchemasQueryOptions } from '@/shared/api/clientPolicies';
import { planReadiness } from '@/shared/client-overview/planReadiness';
import type {
  ClientOverviewReportData,
  ReportNetWorthSnapshot,
} from '@/shared/client-overview/reportData';
import { saToday } from '@/shared/compliance/calendar';
import { api } from '@/utils/api/client';
import { getUserErrorMessage, isAPIError } from '@/utils/errorUtils';
import { logger } from '@/utils/logger';
import { saveFile } from '@/utils/platform/saveFile';
import type { Client } from '../../types';
import { type ReportedOverview, overviewReport } from './overviewReport';
import type { SchemaField } from './policyFields';

/** The saved net worth snapshots. The report is made without them if they cannot be read. */
async function netWorthHistory(clientId: string): Promise<ReportNetWorthSnapshot[]> {
  try {
    const { snapshots } = await api.get<{ snapshots?: ReportNetWorthSnapshot[] }>(
      `/net-worth-snapshots/${clientId}`,
    );
    return (snapshots ?? []).map(({ date, totalAssets, totalLiabilities, netWorth }) => ({
      date,
      totalAssets,
      totalLiabilities,
      netWorth,
    }));
  } catch {
    return [];
  }
}

async function writeReport(report: ClientOverviewReportData): Promise<Blob> {
  // Anything but JSON comes back from the API client as the raw response.
  const response = await api.post<Response>('/reporting/client-overview-pdf', report);
  return response.blob();
}

export function useOverviewReport(
  client: Client,
  overview: ReportedOverview & { loadError: unknown },
) {
  const queryClient = useQueryClient();
  const [making, setMaking] = useState(false);
  // The overview is a new object on every render, and the page header keeps
  // the function: it reads the figures as they are when it is pressed.
  const latest = useRef({ client, overview });
  useEffect(() => {
    latest.current = { client, overview };
  });

  const download = useCallback(async () => {
    const shown = latest.current;
    if (planReadiness(shown.overview) === 'failed') {
      toast.error('The PDF was not made', {
        description:
          'Not all of this client’s figures could be loaded, and a report without them would mislead. Refresh the page and try again.',
      });
      return;
    }
    setMaking(true);
    try {
      const now = new Date();
      const report = overviewReport({
        ...shown,
        // Already loaded if the client has policies: their figures need it too.
        fieldsByCategory: (queryClient.getQueryData(policySchemasQueryOptions().queryKey) ??
          {}) as Record<string, SchemaField[]>,
        netWorthHistory: await netWorthHistory(shown.client.id),
        now,
      });
      const { lastName, firstName } = shown.client;
      saveFile(
        await writeReport(report),
        `Navigate_Wealth_Report_${lastName}_${firstName}_${saToday(now)}.pdf`,
      );
    } catch (error) {
      logger.error('The PDF of a client overview could not be made', error);
      // A request that got no answer carries status 0, and a text about work
      // that may have been done: a report is only read, so it can be asked again.
      const answered = !isAPIError(error) || error.statusCode > 0;
      toast.error('The PDF was not made', {
        description: answered
          ? getUserErrorMessage(error)
          : 'The connection was lost. Please try again.',
      });
    } finally {
      setMaking(false);
    }
  }, [queryClient]);

  return { download, making };
}
