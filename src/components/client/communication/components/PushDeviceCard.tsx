/**
 * PushDeviceCard — "Notifications on this device", on the client's
 * communication preferences page.
 *
 * It is a setting of this browser, not of the account: it acts at once and is
 * not part of the page's Save. It shows only when push is switched on for the
 * platform (`GET /notifications/push/config`), and never inside the store
 * app, which registers through its own plugin (ROADMAP §9b).
 *
 * States: on (with a test button and a way to turn it off), off (a switch),
 * blocked in the browser's own settings, needs the Home Screen (iPhone and
 * iPad), or not possible in this browser.
 *
 * See docs/architecture/push-notifications.md.
 */
import { useState } from 'react';
import { Bell, BellOff, Smartphone } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../ui/card';
import { Button } from '../../../ui/button';
import { Switch } from '../../../ui/switch';
import { useAuth } from '../../../auth/AuthContext';
import { pushKeys } from '../../../../utils/queryKeys';
import { pushApi } from '../../../../utils/push/pushApi';
import {
  disableWebPush,
  enableWebPush,
  webPushState,
  webPushSupport,
  type WebPushState,
} from '../../../../utils/push/webPush';

export function PushDeviceCard() {
  const { user } = useAuth();
  const support = webPushSupport();
  const { data: config } = useQuery({
    queryKey: pushKeys.config(user?.id),
    queryFn: pushApi.config,
    enabled: !!user && support !== 'native',
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const [state, setState] = useState<WebPushState>(() => webPushState(user?.id));
  const [busy, setBusy] = useState(false);

  if (support === 'native' || !config?.enabled || !config.web) return null;
  const web = config.web;

  const turnOn = async () => {
    setBusy(true);
    // No await before this call: Safari asks only inside the tap itself.
    const result = await enableWebPush(web, user?.id);
    setBusy(false);
    setState(webPushState(user?.id));
    if (result.ok) {
      toast.success('Notifications are on for this device.');
    } else if (result.reason === 'blocked') {
      toast.error('Notifications are blocked for this site in your browser settings.');
    } else if (result.reason === 'failed' || result.reason === 'unsupported') {
      toast.error('We could not turn notifications on. Please try again.');
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      await disableWebPush(web);
      toast.success('Notifications are off for this device.');
    } catch {
      toast.error('We could not reach the server. Notifications may still arrive.');
    } finally {
      setBusy(false);
      setState(webPushState(user?.id));
    }
  };

  const sendTest = async () => {
    setBusy(true);
    try {
      const result = await pushApi.test();
      if (result.status === 'sent') toast.success('Test sent. It should arrive in a moment.');
      else if (result.status === 'no_devices') {
        toast.error('This device is not registered any more. Turn notifications off and on again.');
      } else toast.error('The test could not be sent. Please try again later.');
    } catch (error) {
      const limited = (error as { code?: string }).code === 'RATE_LIMITED';
      toast.error(
        limited
          ? 'Too many tests. Please wait a few minutes.'
          : 'The test could not be sent. Please try again later.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-gray-200" data-testid="push-device-card">
      <CardHeader className="bg-gradient-to-br from-blue-50 to-white">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0">
            <Bell className="h-5 w-5 text-blue-600" />
          </div>
          <div className="flex-1 min-w-0">
            <CardTitle>Notifications on this device</CardTitle>
            <CardDescription className="mt-1">
              A notification on this phone or computer when something in your portal needs you. It
              never shows your details, only that there is something to look at.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-6 space-y-4">
        {support === 'needs-install' && (
          <Notice icon={Smartphone}>
            On an iPhone or iPad, notifications work once Navigate Wealth is on your Home Screen. In
            Safari, tap Share, then Add to Home Screen, and open the portal from the new icon.
          </Notice>
        )}

        {support === 'unsupported' && (
          <Notice icon={BellOff}>
            This browser cannot show notifications. Try Chrome, Edge, Firefox or Safari.
          </Notice>
        )}

        {support === 'supported' && state === 'blocked' && (
          <Notice icon={BellOff}>
            Notifications are blocked for this site. Allow them in your browser&rsquo;s site
            settings, then come back here.
          </Notice>
        )}

        {support === 'supported' && state !== 'blocked' && (
          <div className="p-4 rounded-lg border border-gray-200 bg-white">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-gray-900">{state === 'on' ? 'On for this device' : 'Off'}</p>
                <p className="text-sm text-gray-600">
                  {state === 'on'
                    ? 'You can turn this off at any time.'
                    : 'Your browser will ask for permission.'}
                </p>
              </div>
              <Switch
                aria-label="Notifications on this device"
                checked={state === 'on'}
                disabled={busy}
                onCheckedChange={(checked) => void (checked ? turnOn() : turnOff())}
                className="data-[state=checked]:bg-[#6d28d9] flex-shrink-0"
              />
            </div>
          </div>
        )}

        {support === 'supported' && state === 'on' && (
          <Button
            variant="outline"
            className="min-h-11 w-full sm:w-auto"
            disabled={busy}
            onClick={() => void sendTest()}
          >
            Send a test notification
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Notice({ icon: Icon, children }: { icon: typeof Bell; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-700">
      <Icon className="h-4 w-4 mt-0.5 flex-shrink-0 text-gray-500" aria-hidden />
      <p>{children}</p>
    </div>
  );
}
