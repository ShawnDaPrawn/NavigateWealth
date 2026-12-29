/**
 * One form for adding a recipient and for changing one.
 *
 * What is entered goes to the list as it is typed, so that nobody is lost when
 * the draft is saved or the wizard moves on while the form is open. "Cancel"
 * puts back what was there before.
 */
import { useId, useState } from 'react';
import {
  Building2,
  Check,
  Info,
  Lock,
  PenSquare,
  ScrollText,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Card, CardContent } from '../../../../ui/card';
import { Checkbox } from '../../../../ui/checkbox';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select';
import { isEmailAddress } from '../../../../../shared/email/emailAddress';
import { recipientsToFinish } from '../../../../../shared/esign/recipients';
import { SIGNER_ROLES } from '../constants';
import type { ClientChoices, SystemClient } from '../hooks/useClientChoices';
import { ROLE_OF_KIND, isRoleOfKind, samePerson } from '../recipientIdentity';
import type { SignerFormData, SignerKind } from '../types';
import { ClientSearch } from './ClientSearch';

// Explicit about what each kind means, so that nobody who has to sign is only
// sent a copy, or the other way round.
const KIND_OPTIONS: Array<{
  value: SignerKind;
  label: string;
  sublabel: string;
  icon: typeof PenSquare;
  accent: string;
}> = [
  {
    value: 'signer',
    label: 'Needs to sign',
    sublabel: 'Standard signer — must complete fields',
    icon: PenSquare,
    accent: 'border-purple-500 bg-purple-50 text-purple-700',
  },
  {
    value: 'witness',
    label: 'Witness',
    sublabel: 'Co-signs to attest the agreement',
    icon: ScrollText,
    accent: 'border-amber-500 bg-amber-50 text-amber-700',
  },
  {
    value: 'cc',
    label: 'Receives a copy',
    sublabel: 'Notified only — does not sign',
    icon: Send,
    accent: 'border-cyan-500 bg-cyan-50 text-cyan-700',
  },
];

/**
 * An access code, a mobile number and a consent belong to one person. They are
 * never carried over to another, or to another address.
 */
const nothingOf = (kind: SignerKind) => ({
  accessCode: undefined,
  phone: undefined,
  smsOptIn: false,
  otpRequired: kind !== 'cc',
});

interface RecipientFormProps {
  recipient: SignerFormData;
  /** The place in the signing order of somebody who is changed. Somebody new has none yet. */
  place?: number;
  /** Everybody else on the document. */
  others: readonly SignerFormData[];
  choices: ClientChoices;
  /** A template keeps what a recipient does, not who they are. */
  placesOnly: boolean;
  onChange: (next: SignerFormData) => void;
  onDone: () => void;
  onCancel: () => void;
}

export function RecipientForm({
  recipient,
  place,
  others,
  choices,
  placesOnly,
  onChange,
  onDone,
  onCancel,
}: RecipientFormProps) {
  const { name, email, clientId, kind = 'signer', otpRequired, smsOptIn } = recipient;
  const role = recipient.role || ROLE_OF_KIND[kind];
  const phone = recipient.phone ?? '';
  const [byHand, setByHand] = useState(!clientId && !!(name || email));
  const [pressed, setPressed] = useState(false);
  const id = useId();
  const signs = kind !== 'cc';
  const ownNumber = choices.clients.find((client) => client.id === clientId)?.nationalId;
  const change = (part: Partial<SignerFormData>) => onChange({ ...recipient, ...part });

  const enterByHand = () => {
    setByHand(true);
    setPressed(false);
    // Other details than the ones on the client's record: somebody else.
    if (clientId)
      change({
        ...nothingOf(kind),
        name: '',
        email: '',
        clientId: undefined,
        isSystemClient: false,
      });
  };

  const choose = (client: SystemClient) => {
    if (client.id === clientId) return;
    change({
      ...nothingOf(kind),
      name: client.name,
      email: client.email,
      clientId: client.id,
      isSystemClient: true,
      accessCode: signs ? client.nationalId : undefined,
    });
  };

  const changeKind = (next: SignerKind) => {
    const becomesSigner = !signs && next !== 'cc';
    change({
      kind: next,
      // A role that somebody chose stays, for anybody who has one.
      ...((next === 'cc' || isRoleOfKind(role)) && { role: ROLE_OF_KIND[next] }),
      ...((next === 'cc' || becomesSigner) && nothingOf(next)),
    });
  };

  const problems: { person?: string; name?: string; email?: string } = {};
  if (!placesOnly) {
    if (byHand) {
      if (!name.trim()) problems.name = 'Name is required';
      if (!email.trim()) problems.email = 'Email is required';
      else if (!isEmailAddress(email)) problems.email = 'Invalid email address';
    } else {
      problems.person =
        name || email
          ? (recipientsToFinish([recipient]) ?? undefined)
          : 'Please select a client from the system';
    }
    if (email && others.some((other) => samePerson(other, recipient)))
      problems[byHand ? 'email' : 'person'] = 'This recipient has already been added';
  }
  const errors = pressed ? problems : {};

  const finish = () => {
    if (Object.values(problems).some(Boolean)) setPressed(true);
    else onDone();
  };

  const tab = (active: boolean) =>
    `flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors ${
      active ? 'bg-white text-purple-700 shadow-sm' : 'text-gray-500 hover:text-gray-700'
    }`;

  return (
    <Card
      className={
        place
          ? 'border-2 border-purple-500 shadow-md'
          : 'border-2 border-dashed border-purple-300 bg-purple-50/30'
      }
    >
      <CardContent className="p-5 space-y-5">
        <div className="flex justify-between items-center">
          <h4 className="font-semibold text-gray-900">
            {place ? `Editing Recipient ${place}` : 'Add Recipient'}
          </h4>
          <Button aria-label="Close" variant="ghost" size="sm" onClick={onCancel}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        {placesOnly ? (
          <p className="flex items-start gap-2 text-sm text-gray-600">
            <Info className="h-4 w-4 text-gray-500 mt-0.5 shrink-0" />
            Say what this recipient does. Who it is, with their email address and access code, is
            filled in each time the template is used.
          </p>
        ) : (
          <>
            <div className="flex gap-2 p-1 bg-gray-100 rounded-lg">
              <button
                type="button"
                aria-pressed={!byHand}
                onClick={() => {
                  setByHand(false);
                  setPressed(false);
                }}
                className={tab(!byHand)}
              >
                <Building2 className="h-4 w-4" />
                Select from System
              </button>
              <button
                type="button"
                aria-pressed={byHand}
                onClick={enterByHand}
                className={tab(byHand)}
              >
                <UserPlus className="h-4 w-4" />
                Enter Manually
              </button>
            </div>

            {byHand ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label>Full Name *</Label>
                  <Input
                    placeholder="e.g. John Smith"
                    value={name}
                    onChange={(e) => change({ name: e.target.value })}
                    className={errors.name ? 'border-red-300' : ''}
                  />
                  {errors.name && <p className="text-xs text-red-500">{errors.name}</p>}
                </div>
                <div className="space-y-1">
                  <Label>Email Address *</Label>
                  <Input
                    type="email"
                    placeholder="john@example.com"
                    value={email}
                    onChange={(e) =>
                      change({ ...(email && nothingOf(kind)), email: e.target.value })
                    }
                    className={errors.email ? 'border-red-300' : ''}
                  />
                  {errors.email && <p className="text-xs text-red-500">{errors.email}</p>}
                </div>
              </div>
            ) : (
              <ClientSearch
                choices={choices}
                others={others}
                chosen={name || email ? recipient : null}
                onChoose={choose}
                error={errors.person}
              />
            )}
          </>
        )}

        <div className="space-y-2 pt-2 border-t border-gray-200">
          <Label>What does this recipient need to do?</Label>
          <div role="group" className="grid grid-cols-3 gap-2">
            {KIND_OPTIONS.map(({ value, label, sublabel, icon: Icon, accent }) => (
              <button
                type="button"
                key={value}
                aria-pressed={kind === value}
                onClick={() => kind !== value && changeKind(value)}
                className={`text-left rounded-lg border-2 p-3 transition-colors ${
                  kind === value ? accent : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <Icon className="h-4 w-4" />
                  <span className="text-sm font-semibold">{label}</span>
                </div>
                <span className="text-xs text-gray-500 block leading-snug">{sublabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Somebody who only gets a copy signs nothing, so there is nothing to secure. */}
        {signs && (
          <div className="space-y-4 pt-2 border-t border-gray-200">
            <div className="space-y-1">
              <Label>Signing Role</Label>
              <Select value={role} onValueChange={(next) => change({ role: next })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...new Set([role, ...SIGNER_ROLES.map(({ label }) => label)])].map((label) => (
                    <SelectItem key={label} value={label}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {!placesOnly && (
                <div className="space-y-1">
                  <Label>Access Code (Optional)</Label>
                  <div className="relative">
                    <Lock className="absolute left-2 top-2.5 h-4 w-4 text-gray-400" />
                    <Input
                      className="pl-8"
                      placeholder="e.g. 1234"
                      value={recipient.accessCode ?? ''}
                      onChange={(e) => change({ accessCode: e.target.value || undefined })}
                    />
                  </div>
                  <p className="text-xs text-gray-400">
                    {ownNumber && recipient.accessCode === ownNumber
                      ? 'The client’s own ID or passport number. The signing page asks them for it.'
                      : 'Additional security code the signer must enter. Give it to them yourself: the email does not mention it.'}
                  </p>
                </div>
              )}
              <div className={`flex items-center space-x-2 ${placesOnly ? '' : 'pt-6'}`}>
                <Checkbox
                  id={`${id}otp`}
                  checked={otpRequired}
                  onCheckedChange={(checked) => change({ otpRequired: checked === true })}
                />
                <Label htmlFor={`${id}otp`} className="text-sm cursor-pointer">
                  Require OTP Verification
                </Label>
              </div>
            </div>

            {/* P5.1 — the SMS channel: a number alone is not a consent. */}
            {!placesOnly && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label>Mobile Number (Optional)</Label>
                  <Input
                    type="tel"
                    placeholder="e.g. 082 123 4567"
                    value={phone}
                    onChange={(e) =>
                      change({ phone: e.target.value || undefined, smsOptIn: false })
                    }
                  />
                  <p className="text-xs text-gray-400">
                    Enables SMS channel for OTP / invites when consent is given.
                  </p>
                </div>
                <div className="flex items-center space-x-2 pt-6">
                  <Checkbox
                    id={`${id}sms`}
                    checked={!!smsOptIn}
                    onCheckedChange={(checked) => change({ smsOptIn: checked === true })}
                    disabled={!phone.trim()}
                  />
                  <Label
                    htmlFor={`${id}sms`}
                    className={`text-sm cursor-pointer ${phone.trim() ? '' : 'text-gray-400'}`}
                  >
                    Signer consents to SMS
                  </Label>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 flex-wrap">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={finish} className="bg-purple-600 hover:bg-purple-700 text-white">
            <Check className="h-4 w-4 mr-2" />
            {place ? 'Save Changes' : 'Add Recipient'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
