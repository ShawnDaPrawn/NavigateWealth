/**
 * ServiceFnaPanel — inline Financial Needs Discovery for a single service domain
 */

import { forwardRef } from 'react';
import { ClientFNAHub } from '../client/fna-intake/ClientFNAHub';
import { useFnaBatchStatus } from '@/shared/fna-intake/hooks/useFnaBatchStatus';
import type { FnaIntakeDomain } from '@/services/fna-intake-api';

type ServiceFnaType = FnaIntakeDomain;

interface ServiceFnaPanelProps {
  clientId: string;
  fnaType: ServiceFnaType;
  title?: string;
  description?: string;
  className?: string;
  /** When false, omits the section header (e.g. inside ServiceFnaModal). */
  showHeader?: boolean;
}

export const ServiceFnaPanel = forwardRef<HTMLDivElement, ServiceFnaPanelProps>(
  function ServiceFnaPanel(
    {
      clientId,
      fnaType,
      title = 'Financial Needs Discovery',
      description = 'Share your information or view your published analysis',
      className,
      showHeader = true,
    },
    ref,
  ) {
    const {
      data: batchFnaData,
      error: batchStatusError,
      isLoading: batchStatusLoading,
      refetch: refetchBatchStatus,
    } = useFnaBatchStatus(clientId, { enabled: !!clientId });

    return (
      <div
        ref={ref}
        id={`service-fna-panel-${fnaType}`}
        className={
          showHeader
            ? `ds-card min-w-0 scroll-mt-24 overflow-hidden ${className ?? ''}`
            : (className ?? '')
        }
      >
        {showHeader && (
          <div className="ds-card-h">
            <div className="min-w-0">
              <h2 className="ds-h2">Your needs analysis</h2>
              <p className="ds-meta">{description}</p>
            </div>
          </div>
        )}
        <div className={showHeader ? 'px-5 py-4' : ''}>
          <ClientFNAHub
            clientId={clientId}
            fnaType={fnaType}
            batchItem={batchFnaData?.find((item) => item.key === fnaType)}
            title={title}
            statusError={batchStatusError?.message ?? null}
            onRetryStatus={() => void refetchBatchStatus()}
            isStatusLoading={batchStatusLoading}
          />
        </div>
      </div>
    );
  },
);
