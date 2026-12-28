/**
 * The recipients of a document: who signs, in which order, and who only gets a
 * copy. Used by the wizard's second step and by the studio's recipients page.
 */
import { useEffect, useState } from 'react';
import { Info, UserPlus, Users } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { CURRENT_MAX_SIGNERS } from '../constants';
import { useClientChoices } from '../hooks/useClientChoices';
import type { SignerFormData } from '../types';
import { RecipientForm } from './RecipientForm';
import { RecipientRow } from './RecipientRow';

/**
 * Optional client context — when provided, the client is pre-populated as
 * the first signer on mount (but fully removable). Used by the Client
 * Management E-Sign tab so the wizard pre-fills the profile's client.
 */
export interface ClientContext {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface RecipientsManagerProps {
  signers: SignerFormData[];
  onChange: (signers: SignerFormData[]) => void;
  disabled?: boolean;
  /** When set, the client is auto-added as first signer on mount (removable). */
  clientContext?: ClientContext;
  /**
   * How the envelope routes. The help text below always described sequential
   * signing ("notified once the previous signer completes"), even for
   * envelopes sent to everyone at once.
   */
  signingMode?: 'sequential' | 'parallel';
  /** For a template: asks what each recipient does, and not who they are. */
  placesOnly?: boolean;
}

const NOBODY: SignerFormData = {
  name: '',
  email: '',
  role: 'Signer',
  kind: 'signer',
  otpRequired: true,
};

export function RecipientsManager({
  signers,
  onChange,
  disabled = false,
  clientContext,
  signingMode = 'sequential',
  placesOnly = false,
}: RecipientsManagerProps) {
  const choices = useClientChoices();
  /** Whose form is open, and who stood there before: nobody, for somebody new. */
  const [open, setOpen] = useState<{ index: number; before: SignerFormData | null } | null>(null);
  /** Somebody new joins the list with their first letter. Until then they are kept here. */
  const [entered, setEntered] = useState<SignerFormData>(NOBODY);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const save = (list: SignerFormData[]) =>
    onChange(list.map((signer, i) => ({ ...signer, order: i + 1 })));

  /** The list with other people, or nobody, in one place. */
  const withPlace = (index: number, ...people: SignerFormData[]) => [
    ...signers.slice(0, index),
    ...people,
    ...signers.slice(index + 1),
  ];

  // Auto-populate client as first signer when clientContext is provided
  // and no signers have been added yet (runs once on mount).
  useEffect(() => {
    if (clientContext && clientContext.email && signers.length === 0) {
      onChange([
        {
          name: `${clientContext.firstName} ${clientContext.lastName}`.trim(),
          email: clientContext.email,
          role: 'Client',
          order: 1,
          otpRequired: true,
          clientId: clientContext.id,
          isSystemClient: true,
        },
      ]);
    }
    // Only run on mount — intentionally excluding onChange/signers from deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startAdding = () => {
    setEntered(NOBODY);
    setOpen({ index: signers.length, before: null });
    // A template's place has nothing left to be filled in.
    if (placesOnly) save([...signers, NOBODY]);
  };

  const changeOpen = (next: SignerFormData) => {
    if (!open) return;
    setEntered(next);
    const { index, before } = open;
    if (before || placesOnly || next.name || next.email) save(withPlace(index, next));
    else if (signers[index]) save(withPlace(index));
  };

  const cancel = () => {
    if (!open) return;
    const { index, before } = open;
    if (signers[index]) save(withPlace(index, ...(before ? [before] : [])));
    setOpen(null);
  };

  const finish = () => {
    if (!open) return;
    const { name, email, ...rest } = signers[open.index];
    save(withPlace(open.index, { ...rest, name: name.trim(), email: email.trim() }));
    setOpen(null);
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= signers.length) return;
    const list = [...signers];
    list.splice(to, 0, ...list.splice(from, 1));
    save(list);
    setOpen(null);
  };

  const adding = !!open && !open.before;
  // Somebody new keeps one place from the first letter on: a form that moved
  // would lose the keyboard.
  const shown = open && !signers[open.index] ? [...signers, entered] : signers;
  const form = open && (
    <RecipientForm
      recipient={signers[open.index] ?? entered}
      place={adding ? undefined : open.index + 1}
      others={signers.filter((_, i) => i !== open.index)}
      choices={choices}
      placesOnly={placesOnly}
      onChange={changeOpen}
      onDone={finish}
      onCancel={cancel}
    />
  );

  return (
    <div className="space-y-6">
      {/* No heading here: both callers already title this region — the wizard
          step through `EsignWizardSection`, the studio through its sheet — so a
          third "Recipients" inside them read as a nested page. The add button
          is also hidden while the list is empty, where the empty state below
          carries the same call to action. */}
      {signers.length < CURRENT_MAX_SIGNERS && !adding && signers.length > 0 && (
        <div className="flex justify-end">
          <Button
            onClick={startAdding}
            disabled={disabled}
            className="bg-purple-600 hover:bg-purple-700 text-white"
          >
            <UserPlus className="h-4 w-4 mr-2" />
            Add Recipient
          </Button>
        </div>
      )}

      <div className="space-y-3">
        {shown.map((signer, index) =>
          open?.index === index ? (
            <div key={`signer-${index}`}>{form}</div>
          ) : (
            <RecipientRow
              key={`signer-${index}`}
              signer={signer}
              index={index}
              count={signers.length}
              disabled={disabled}
              placesOnly={placesOnly}
              onDragStart={(e) => {
                setDraggedIndex(index);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (draggedIndex === null || draggedIndex === index) return;
                move(draggedIndex, index);
                setDraggedIndex(index);
              }}
              onMove={(delta) => move(index, index + delta)}
              onEdit={() => setOpen({ index, before: signer })}
              onRemove={() => {
                save(withPlace(index));
                setOpen(null);
              }}
            />
          ),
        )}
        {signers.length === 0 && !adding && (
          <div className="text-center py-12 bg-gray-50 rounded-lg border-2 border-dashed border-gray-200">
            <Users className="h-10 w-10 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500 font-medium">No recipients added yet</p>
            <p className="text-xs text-gray-400 mt-1">
              {placesOnly
                ? 'Say who takes part each time the template is used'
                : 'Add a client from the system or enter details manually'}
            </p>
            <Button variant="link" onClick={startAdding} className="text-purple-600 mt-2">
              Add your first recipient
            </Button>
          </div>
        )}
      </div>

      {signers.length > 0 && (
        <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
          <div className="flex items-start gap-2">
            <Info className="h-4 w-4 text-gray-500 mt-0.5 shrink-0" />
            <div className="text-sm text-gray-600">
              <p className="font-medium text-gray-700">Signing Order</p>
              <p className="mt-1">
                {signingMode === 'parallel'
                  ? 'Everyone is sent the document at the same time and can sign in any order.'
                  : 'Recipients will receive the document in the numbered order shown above.'}
                {signingMode !== 'parallel' &&
                  signers.length > 1 &&
                  ' Each signer will be notified once the previous signer completes.'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
