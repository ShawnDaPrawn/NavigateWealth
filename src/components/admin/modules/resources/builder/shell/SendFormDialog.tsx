/**
 * Send to fill in: makes a link that sends this form, as it is saved now, to
 * one person. They open it at /requests/:id, fill the form in and send it
 * back; their answers are kept with the copy of the form they saw. The link
 * takes one submission and closes after 30 days (`form-requests-routes.ts`).
 *
 * The person is a client picked from the list, or anyone named. The admin
 * copies the link and sends it themselves.
 *
 * Until the answers can be read in the admin, Send is shown to super admins
 * only, marked Soon (GUIDELINES §8.5, rule 8).
 */
import { useState, type ComponentProps, type KeyboardEvent } from 'react';
import { Check, Copy, Link2, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { DsButton, SoonBadge } from '../../../../layout/page';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '../../../../../ui/dialog';
import { Input } from '../../../../../ui/input';
import { Label } from '../../../../../ui/label';
import { ClientPicker } from '../../../../../shared/ClientPicker';
import { formRequestsApi } from '../../api';
import { useCurrentUserPermissions } from '../../../personnel';
import { formRequestUrl } from '@/utils/formRequests';

type PickedClient = ComponentProps<typeof ClientPicker>['selectedClient'];

interface SendFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  resourceId: string;
  formName: string;
}

interface MadeLink {
  url: string;
  name: string;
  closes: string;
}

function closingDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function SendFormDialog({ open, onOpenChange, resourceId, formName }: SendFormDialogProps) {
  const [client, setClient] = useState<PickedClient>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<MadeLink | null>(null);
  const [copied, setCopied] = useState(false);

  const reset = () => {
    setClient(null);
    setName('');
    setEmail('');
    setMade(null);
    setCopied(false);
  };

  // While a link is being made the dialog stays open: the link exists once the
  // server answers, and it is shown to the admin rather than dropped.
  const close = (next: boolean) => {
    if (!next && making) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const pick = (picked: PickedClient) => {
    setClient(picked);
    if (picked) {
      setName(`${picked.firstName} ${picked.lastName}`.trim());
      setEmail(picked.email ?? '');
    }
  };

  const make = async () => {
    const recipientName = name.trim();
    if (!recipientName || making) return;
    setMaking(true);
    try {
      const link = await formRequestsApi.create(resourceId, {
        clientId: client?.id,
        recipientName,
        recipientEmail: email.trim() || undefined,
      });
      setMade({
        url: formRequestUrl(link.id),
        name: recipientName,
        closes: closingDate(link.expiresAt),
      });
    } catch (error) {
      toast.error('Could not make the link', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setMaking(false);
    }
  };

  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void make();
  };

  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied(true);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link. Select it and copy it yourself.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-[480px]">
        <DialogTitle>Send to fill in</DialogTitle>
        <DialogDescription>
          {made
            ? `The link for ${made.name} to fill in ${formName}. It takes one submission and closes on ${made.closes}.`
            : `A link to ${formName} for one person. Their answers are kept with a copy of the form as it is saved now.`}
        </DialogDescription>

        {made ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="form-request-link">Link</Label>
            <div className="flex min-w-0 gap-2">
              <Input
                id="form-request-link"
                readOnly
                value={made.url}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 font-mono text-xs"
              />
              <DsButton
                variant="primary"
                size="sm"
                onClick={() => void copy()}
                className="h-9 shrink-0"
              >
                {copied ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                {copied ? 'Copied' : 'Copy link'}
              </DsButton>
            </div>
          </div>
        ) : (
          // Not a <form>: the client picker's search is a form of its own, and
          // its submit would be this one's. Enter in Name or Email makes the link.
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label>Client</Label>
              <ClientPicker selectedClient={client} onSelect={pick} />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="form-request-name">Name</Label>
              <Input
                id="form-request-name"
                value={name}
                maxLength={200}
                autoComplete="off"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={onEnter}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="form-request-email">Email (optional)</Label>
              <Input
                id="form-request-email"
                type="email"
                value={email}
                maxLength={320}
                autoComplete="off"
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={onEnter}
              />
            </div>
            <DialogFooter className="gap-2">
              <DsButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => close(false)}
                disabled={making}
              >
                Cancel
              </DsButton>
              <DsButton
                variant="primary"
                size="sm"
                onClick={() => void make()}
                disabled={!name.trim() || making}
              >
                {making ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                )}
                {making ? 'Making link' : 'Make link'}
              </DsButton>
            </DialogFooter>
          </div>
        )}

        {made && (
          <DialogFooter>
            <DsButton variant="default" size="sm" onClick={() => close(false)}>
              Done
            </DsButton>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The top bar's Send button. `prepare` saves the form if it has changes and
 * answers its id, or nothing when the save failed.
 */
export function SendFormButton({
  formName,
  prepare,
}: {
  formName: string;
  prepare: () => Promise<string | undefined>;
}) {
  const { isSuperAdmin } = useCurrentUserPermissions();
  const [resourceId, setResourceId] = useState<string>();
  const [open, setOpen] = useState(false);
  const [preparing, setPreparing] = useState(false);
  if (!isSuperAdmin) return null;

  const start = async () => {
    setPreparing(true);
    try {
      const id = await prepare();
      if (id) {
        setResourceId(id);
        setOpen(true);
      }
    } finally {
      setPreparing(false);
    }
  };

  return (
    <>
      <DsButton
        variant="ghost"
        size="sm"
        onClick={() => void start()}
        disabled={preparing}
        title="Send to fill in"
        className="order-3 shrink-0 lg:order-last"
      >
        {preparing ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Send className="h-4 w-4" aria-hidden="true" />
        )}
        <span className="sr-only sm:not-sr-only">Send</span>
        <SoonBadge />
      </DsButton>
      {resourceId && (
        <SendFormDialog
          open={open}
          onOpenChange={setOpen}
          resourceId={resourceId}
          formName={formName}
        />
      )}
    </>
  );
}
