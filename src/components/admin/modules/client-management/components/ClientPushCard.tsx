/**
 * ClientPushCard — the client's push notification devices and their recent
 * notifications, on the client profile's Security tab.
 *
 * Reads `GET /notifications/admin/users/:id/push` (admin only). An admin can
 * stop sending to one device; the client turns it back on from that device.
 * Tokens never reach the browser.
 *
 * See docs/architecture/push-notifications.md.
 */
import { useState } from 'react';
import { BellOff, RefreshCw } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Button } from '../../../../ui/button';
import { pushKeys } from '../../../../../utils/queryKeys';
import { pushApi, type AdminPushOverview } from '../../../../../utils/push/pushApi';
import { formatDateTime } from './securityTabModel';

const PLATFORM_LABEL: Record<string, string> = {
  web: 'Browser',
  android: 'Android app',
  ios: 'iPhone app',
};

const STATUS_LABEL: Record<AdminPushOverview['history'][number]['status'], string> = {
  accepted: 'Delivered to Firebase',
  rejected: 'Refused',
  failed: 'Failed',
  not_configured: 'Push switched off',
  no_devices: 'No device',
};

export function ClientPushCard({ clientId }: { clientId: string }) {
  const queryClient = useQueryClient();
  const [revoking, setRevoking] = useState<string | null>(null);
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: pushKeys.admin(clientId),
    queryFn: () => pushApi.adminOverview(clientId),
    enabled: !!clientId,
    retry: false,
  });

  async function revoke(deviceId: string) {
    setRevoking(deviceId);
    try {
      await pushApi.adminRevoke(clientId, deviceId);
      toast.success('Notifications stopped for that device');
      await queryClient.invalidateQueries({ queryKey: pushKeys.admin(clientId) });
    } catch {
      toast.error('Could not stop notifications for that device');
    } finally {
      setRevoking(null);
    }
  }

  const devices = data?.devices ?? [];
  const history = data?.history ?? [];

  return (
    <section aria-label="Push notifications" className="rounded-xl border border-nw-line bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-nw-line-2 px-5 py-3.5">
        <h3 className="text-[15px] font-semibold text-nw-ink">Push notifications</h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label="Refresh push notifications"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} aria-hidden />
        </Button>
      </div>

      {isError ? (
        <p role="alert" className="px-5 py-4 text-sm text-nw-amber-700">
          Could not load push notifications.
        </p>
      ) : isLoading ? (
        <p className="px-5 py-4 text-sm text-nw-text-3">Loading</p>
      ) : (
        <div className="divide-y divide-nw-line-2">
          {devices.length === 0 ? (
            <p className="px-5 py-4 text-sm text-nw-text-3">No device receives notifications.</p>
          ) : (
            <ul aria-label="Devices" className="divide-y divide-nw-line-2">
              {devices.map((device) => (
                <li
                  key={device.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-nw-ink">
                      {device.label || PLATFORM_LABEL[device.platform] || device.platform}
                    </p>
                    <p className="text-xs text-nw-text-3">
                      {PLATFORM_LABEL[device.platform] ?? device.platform} · last seen{' '}
                      {formatDateTime(device.lastSeenAt)}
                      {device.failureCount > 0 ? ` · ${device.failureCount} failed` : ''}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void revoke(device.id)}
                    disabled={revoking === device.id}
                  >
                    <BellOff className="h-3.5 w-3.5" aria-hidden />
                    Stop
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {history.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="px-5 pt-3 text-left text-xs font-medium text-nw-text-3">
                  Recent notifications
                </caption>
                <thead>
                  <tr className="text-left text-xs text-nw-text-3">
                    <th className="px-5 py-2 font-medium">When</th>
                    <th className="px-5 py-2 font-medium">Notification</th>
                    <th className="px-5 py-2 font-medium">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {history.slice(0, 10).map((entry, index) => (
                    <tr key={`${entry.createdAt}-${index}`} className="border-t border-nw-line-2">
                      <td className="whitespace-nowrap px-5 py-2 text-nw-text-3">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="px-5 py-2 text-nw-ink">{entry.label}</td>
                      <td className="px-5 py-2 text-nw-text-3">
                        {STATUS_LABEL[entry.status] ?? entry.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
