import { useState } from 'react';
import { toast } from 'sonner';
import { describeRepeat } from '@/shared/communication/schedule';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../ui/alert-dialog';
import { Button } from '../../../../ui/button';
import { useCurrentUserPermissions } from '../../personnel';
import { communicationApi } from '../api';
import type { ActivityLogEntry } from '../types';

/** How a waiting message repeats, and the way to stop it. */
export function ScheduledActions({
  log,
  onCancelled,
}: {
  log: ActivityLogEntry;
  onCancelled: () => void;
}) {
  const { canDo } = useCurrentUserPermissions();
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const repeat = log.scheduling && describeRepeat(log.scheduling);

  const cancel = async () => {
    setConfirming(false);
    setCancelling(true);
    try {
      await communicationApi.cancelCampaign(log.id);
      toast.success('Scheduled message cancelled');
      onCancelled();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The message could not be cancelled');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      {repeat && <span className="text-sm text-muted-foreground">{repeat}</span>}
      {canDo('communication', 'send') && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setConfirming(true)}
          disabled={cancelling}
        >
          {cancelling ? 'Cancelling' : 'Cancel this message'}
        </Button>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this message?</AlertDialogTitle>
            <AlertDialogDescription>
              {repeat
                ? 'It will not be sent, and it will not repeat again.'
                : 'It will not be sent to anyone.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={cancel}>Cancel message</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
