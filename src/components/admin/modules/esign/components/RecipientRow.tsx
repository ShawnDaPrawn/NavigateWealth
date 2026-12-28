/** One recipient in the list: who they are, what they do, and the ways to move, change or remove them. */
import type { DragEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Edit2,
  GripVertical,
  Mail,
  ScrollText,
  Send,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { recipientsToFinish } from '../../../../../shared/esign/recipients';
import { SIGNER_COLORS } from '../constants';
import { isRoleOfKind, recipientLabel } from '../recipientIdentity';
import type { SignerFormData } from '../types';

interface RecipientRowProps {
  signer: SignerFormData;
  index: number;
  count: number;
  disabled: boolean;
  /** A template's recipients have no name and address, and miss none. */
  placesOnly: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onMove: (delta: -1 | 1) => void;
  onEdit: () => void;
  onRemove: () => void;
}

export function RecipientRow({
  signer,
  index,
  count,
  disabled,
  placesOnly,
  onDragStart,
  onDragOver,
  onMove,
  onEdit,
  onRemove,
}: RecipientRowProps) {
  const { kind = 'signer', role = 'Signer', email } = signer;
  const label = recipientLabel({ ...signer, order: index + 1 });
  const unfinished = !placesOnly && !!recipientsToFinish([signer]);
  // "Witness" and "Receives copy" say it all, unless a role was chosen besides.
  const showRole = !!signer.name.trim() && (kind === 'signer' || !isRoleOfKind(role));

  return (
    <div
      draggable={!disabled && count > 1}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      className="group relative flex items-center gap-3 bg-white border border-gray-200 rounded-lg p-4 hover:shadow-md transition-shadow"
    >
      {count > 1 && (
        <div className="cursor-grab text-gray-400 hover:text-gray-600">
          <GripVertical className="h-5 w-5" />
        </div>
      )}

      <div
        className="flex items-center justify-center w-9 h-9 rounded-full text-white font-bold text-sm shrink-0"
        style={{ backgroundColor: SIGNER_COLORS[index % SIGNER_COLORS.length].hex }}
      >
        {index + 1}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h4 className="font-medium text-gray-900">{label}</h4>
          {signer.isSystemClient && (
            <Badge
              variant="outline"
              className="text-xs font-normal bg-green-50 border-green-200 text-green-700"
            >
              <UserCheck className="h-3 w-3 mr-1" />
              System Client
            </Badge>
          )}
          {showRole && (
            <Badge variant="outline" className="text-xs font-normal">
              {role}
            </Badge>
          )}
          {kind === 'cc' && (
            <Badge
              variant="outline"
              className="text-xs font-normal bg-cyan-50 border-cyan-200 text-cyan-700"
            >
              <Send className="h-3 w-3 mr-1" />
              Receives copy
            </Badge>
          )}
          {kind === 'witness' && (
            <Badge
              variant="outline"
              className="text-xs font-normal bg-amber-50 border-amber-200 text-amber-700"
            >
              <ScrollText className="h-3 w-3 mr-1" />
              Witness
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-4 text-sm text-gray-500 mt-1 empty:hidden">
          {email && (
            <span className="flex items-center gap-1 truncate">
              <Mail className="h-3 w-3" />
              {email}
            </span>
          )}
          {unfinished && (
            <span className="text-amber-700">Add a name and a valid email address</span>
          )}
          {kind !== 'cc' && (signer.accessCode || signer.otpRequired) && (
            <span className="flex items-center gap-1 text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded text-xs">
              <Shield className="h-3 w-3" />
              Secured
            </span>
          )}
        </div>
      </div>

      {!disabled && (
        <div className="flex items-center gap-1 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 [@media(hover:hover)]:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex-wrap">
          {/* Dragging alone cannot be done with a keyboard, and rarely works on a touch screen. */}
          {count > 1 && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onMove(-1)}
                disabled={index === 0}
                aria-label={`Move ${label} up`}
              >
                <ChevronUp className="h-4 w-4 text-gray-500" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onMove(1)}
                disabled={index === count - 1}
                aria-label={`Move ${label} down`}
              >
                <ChevronDown className="h-4 w-4 text-gray-500" />
              </Button>
            </>
          )}
          <Button variant="ghost" size="sm" onClick={onEdit} aria-label={`Edit ${label}`}>
            <Edit2 className="h-4 w-4 text-gray-500" />
          </Button>
          <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove ${label}`}>
            <Trash2 className="h-4 w-4 text-red-500" />
          </Button>
        </div>
      )}
    </div>
  );
}
