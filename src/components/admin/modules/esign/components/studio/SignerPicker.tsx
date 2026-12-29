/** "Placing fields for": whose fields the next ones put on the page will be. */
import { ChevronDown } from 'lucide-react';
import { Button } from '../../../../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../ui/dropdown-menu';
import type { SignerFormData } from '../../types';
import { SIGNER_COLORS } from '../../constants';
import {
  findRecipient,
  findRecipientIndex,
  recipientIdOf,
  recipientLabel,
} from '../../recipientIdentity';

interface SignerPickerProps {
  signers: SignerFormData[];
  selectedSignerId: string | undefined;
  onSelect: (recipientId: string) => void;
}

const LABEL_ID = 'esign-placing-fields-for';

export function SignerPicker({ signers, selectedSignerId, onSelect }: SignerPickerProps) {
  // Somebody who only receives a copy has nothing to fill in.
  const eligible = signers.filter((signer) => signer.kind !== 'cc');
  const colorOf = (id: string | undefined) => {
    const index = findRecipientIndex(signers, id);
    return index < 0 ? '#6d28d9' : SIGNER_COLORS[index % SIGNER_COLORS.length].hex;
  };

  return (
    <div className="p-4 border-b">
      <span
        id={LABEL_ID}
        className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2 block"
      >
        Placing Fields For
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            id={`${LABEL_ID}-choice`}
            aria-labelledby={`${LABEL_ID} ${LABEL_ID}-choice`}
            variant="outline"
            className="w-full justify-between"
          >
            <div className="flex items-center gap-2 min-w-0 overflow-hidden">
              <div
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: colorOf(selectedSignerId) }}
              />
              <span className="truncate text-sm">
                {recipientLabel(findRecipient(eligible, selectedSignerId), 'Select signer')}
              </span>
            </div>
            <ChevronDown className="h-4 w-4 opacity-50 shrink-0 ml-2" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="start">
          {eligible.map((signer) => {
            const id = recipientIdOf(signer);
            return (
              <DropdownMenuItem
                key={id}
                onClick={() => onSelect(id)}
                className="flex items-center gap-2"
              >
                <div
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: colorOf(id) }}
                />
                <span className="flex-1 truncate">{recipientLabel(signer)}</span>
                <span className="text-xs text-gray-400">
                  {signer.kind === 'witness' ? 'Witness' : signer.role || 'Signer'}
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
