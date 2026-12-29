/** "Assigned to" in a field's properties: who completes this field. */
import { useId } from 'react';
import { Label } from '../../../../../ui/label';
import type { SignerFormData } from '../../types';
import { SIGNER_COLORS } from '../../constants';
import {
  findRecipient,
  findRecipientIndex,
  recipientIdOf,
  recipientLabel,
} from '../../recipientIdentity';

interface AssigneeSelectProps {
  signers: SignerFormData[];
  signerId: string | null | undefined;
  onAssign: (recipientId: string) => void;
}

export function AssigneeSelect({ signers, signerId, onAssign }: AssigneeSelectProps) {
  const id = useId();
  const assigned = findRecipient(signers, signerId);
  const color = SIGNER_COLORS[findRecipientIndex(signers, signerId) % SIGNER_COLORS.length];

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Assigned To</Label>
      <div className="relative">
        <select
          id={id}
          className="w-full p-2 border rounded-md text-sm bg-white focus:ring-2 focus:ring-purple-500 outline-none appearance-none"
          value={assigned ? recipientIdOf(assigned) : ''}
          onChange={(e) => onAssign(e.target.value)}
        >
          {!assigned && (
            <option value="" disabled>
              Nobody — choose a recipient
            </option>
          )}
          {signers
            .filter((signer) => signer.kind !== 'cc')
            .map((signer) => (
              <option key={recipientIdOf(signer)} value={recipientIdOf(signer)}>
                {recipientLabel(signer)} ({signer.role || 'Signer'})
              </option>
            ))}
        </select>
        <div className="absolute right-2 top-2.5 pointer-events-none">
          <div className="w-2 h-2 border-r border-b border-gray-500 transform rotate-45 mb-1" />
        </div>
      </div>
      {assigned && (
        <div className="flex items-center gap-2 mt-1">
          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: color.hex }} />
          <span className="text-xs text-muted-foreground">{assigned.email}</span>
        </div>
      )}
    </div>
  );
}
