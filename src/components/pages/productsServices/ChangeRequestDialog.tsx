/**
 * Give an instruction — the client picks one of their policies and says what
 * should change. It is filed for the practice as a change request
 * (`POST /client-portal/change-requests`) and shows under "Your requests".
 */
import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Label } from '../../ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Textarea } from '../../ui/textarea';
import type { ProductHolding } from '../portfolio/api';
import { changeRequestKeys, sendChangeRequest } from './changeRequestApi';
import { moduleForHolding } from './policiesView';
import { getChangeOptionsForHolding } from './serviceDerivation';

interface ChangeRequestDialogProps {
  open: boolean;
  onClose: () => void;
  /** The client's policies; only those in a service area can be changed here. */
  holdings: readonly ProductHolding[];
  clientName: string;
  /** The policy to start on, when the client chose one. */
  holdingId?: string;
}

export function ChangeRequestDialog({
  open,
  onClose,
  holdings,
  clientName,
  holdingId,
}: ChangeRequestDialogProps) {
  const queryClient = useQueryClient();
  const changeable = useMemo(() => holdings.filter((h) => moduleForHolding(h)), [holdings]);
  const [selectedId, setSelectedId] = useState('');
  const [changeType, setChangeType] = useState('');
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedId(holdingId ?? changeable[0]?.id ?? '');
    setChangeType('');
    setNotes('');
    setSending(false);
  }, [open, holdingId, changeable]);

  const holding = changeable.find((h) => h.id === selectedId) ?? null;
  const module = holding ? moduleForHolding(holding) : null;
  const options = useMemo(
    () => (module ? getChangeOptionsForHolding(module, holding) : []),
    [module, holding],
  );
  const option = options.find((o) => o.id === changeType) ?? null;

  useEffect(() => {
    if (options.length > 0 && !options.some((o) => o.id === changeType)) {
      setChangeType(options[0].id);
    }
  }, [options, changeType]);

  const submit = async () => {
    if (!holding || !module || !option) return;
    setSending(true);
    try {
      await sendChangeRequest({
        holdingId: holding.id,
        clientName,
        service: module.id,
        serviceLabel: module.title,
        provider: holding.provider,
        productName: holding.product,
        policyNumber: holding.policyNumber,
        currentStatus: holding.status,
        changeType: option.id,
        changeTypeLabel: option.label,
        changeSummary: option.description,
        additionalNotes: notes.trim(),
      });
      toast.success('Your instruction has been sent to us.');
      void queryClient.invalidateQueries({ queryKey: changeRequestKeys.mine });
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Your instruction could not be sent.');
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {/* Named explicitly: `DialogContent` finds a title only among its direct
          children, and would otherwise add a hidden one called "Dialog". */}
      <DialogContent className="sm:max-w-2xl" aria-labelledby="instruction-title">
        <DialogHeader>
          <DialogTitle id="instruction-title" style={{ fontFamily: 'var(--nw-font-serif)' }}>
            Give an instruction
          </DialogTitle>
          <DialogDescription>
            Choose the policy, then tell us what should change. Your adviser&apos;s team picks it up
            and you can follow it under Your requests.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="change-plan">Policy</Label>
            <Select value={selectedId} onValueChange={setSelectedId}>
              <SelectTrigger id="change-plan" className="min-h-[44px]">
                <SelectValue placeholder="Choose a policy" />
              </SelectTrigger>
              <SelectContent>
                {changeable.map((h) => (
                  <SelectItem key={h.id} value={h.id}>
                    {h.provider} {h.product}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {holding && (
              <p className="text-xs text-gray-500">
                Policy number {holding.policyNumber || 'on file'}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="change-type">What should change?</Label>
            <Select value={changeType} onValueChange={setChangeType}>
              <SelectTrigger id="change-type" className="min-h-[44px]">
                <SelectValue placeholder="Choose a change" />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {option && <p className="text-xs text-gray-500">{option.description}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="change-notes">Anything else we should know?</Label>
            <Textarea
              id="change-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              rows={5}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" className="min-h-[44px]" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={!holding || !option || sending}
            className="min-h-[44px] bg-[#6d28d9] text-white hover:bg-[#5b21b6]"
          >
            {sending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending
              </>
            ) : (
              'Send instruction'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
