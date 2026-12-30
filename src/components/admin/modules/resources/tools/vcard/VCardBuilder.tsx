import { useId, useState } from 'react';
import { Building2, UserRound } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthContext';
import {
  DsCard,
  DsCardBody,
  DsCardHead,
  DsSegmented,
  DsButton,
  useConfirm,
} from '@/components/admin/layout/page';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { COMPANY } from '@/config/companyFacts';
import { useCurrentUserPermissions } from '../../../personnel/shell';
import { buildCard, initialContact, type CardKind, type Contact } from './contact';
import { ShareCard } from './ShareCard';

const options = [
  {
    value: 'staff',
    label: (
      <>
        <UserRound size={16} aria-hidden />
        Staff member
      </>
    ),
  },
  {
    value: 'business',
    label: (
      <>
        <Building2 size={16} aria-hidden />
        Business
      </>
    ),
  },
] as const;

export default function VCardBuilder() {
  const { user } = useAuth();
  const { permissions: own, isLoading } = useCurrentUserPermissions();
  if (isLoading) return <Skeleton className="h-96" />;
  const staff = initialContact('staff');
  // The staff list's name first: the account keeps the one it was made with.
  const named = own?.firstName || own?.lastName ? own : user;
  staff.firstName = named?.firstName ?? '';
  staff.lastName = named?.lastName ?? '';
  // Sign-in addresses outside the firm's domain may be private.
  if (user?.email.toLowerCase().endsWith(COMPANY.email.slice(COMPANY.email.indexOf('@')))) {
    staff.email = user.email;
  }
  return <Editor key={user?.id} staff={staff} />;
}

function Editor({ staff }: { staff: Contact }) {
  const [kind, setKind] = useState<CardKind>(
    staff.firstName || staff.lastName ? 'staff' : 'business',
  );
  const [cards, setCards] = useState(() => ({ staff, business: initialContact('business') }));
  const { confirm, confirmDialog } = useConfirm();
  const id = useId();
  const contact = cards[kind];
  const card = buildCard(kind, contact);

  function change(patch: Partial<Contact>) {
    setCards((current) => ({ ...current, [kind]: { ...current[kind], ...patch } }));
  }

  async function reset() {
    if (
      await confirm({
        title: 'Reset this card?',
        description: 'Your edits to this card will be lost. The other card will stay as it is.',
        confirmLabel: 'Reset card',
        destructive: true,
      })
    )
      change(kind === 'staff' ? staff : initialContact('business'));
  }

  function field(
    key: Exclude<keyof Contact, 'includeAddress'>,
    label: string,
    type = 'text',
    maxLength = 60,
  ) {
    const inputId = id + key;
    const error = card.errors[key];
    return (
      <div className="grid min-w-0 content-start gap-2">
        <Label htmlFor={inputId}>{label}</Label>
        <Input
          id={inputId}
          type={type}
          value={contact[key]}
          maxLength={maxLength}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={error ? inputId + '-error' : undefined}
          onChange={(event) => change({ [key]: event.target.value })}
        />
        {error && (
          <span id={inputId + '-error'} role="alert" className="text-sm text-destructive">
            {error}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="@container">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <DsSegmented<CardKind>
          label="Card type"
          options={options}
          value={kind}
          onChange={setKind}
        />
      </div>
      <div className="grid items-start gap-5 @3xl:grid-cols-2">
        <DsCard>
          <DsCardHead
            title={kind === 'staff' ? 'Staff details' : 'Business details'}
            actions={
              <DsButton size="sm" variant="ghost" onClick={reset}>
                Reset card
              </DsButton>
            }
          />
          <DsCardBody className="grid gap-5">
            {kind === 'staff' && (
              <>
                <div className="grid gap-4 @lg:grid-cols-2">
                  {field('firstName', 'First name')}
                  {field('lastName', 'Surname')}
                </div>
                {field('title', 'Job title', 'text', 90)}
              </>
            )}
            {field('email', 'Work email', 'email', 180)}
            <div className="grid gap-4 @lg:grid-cols-2">
              {field('mobile', 'Mobile', 'tel', 30)}
              {field('phone', 'Office phone', 'tel', 30)}
            </div>
            {field('website', 'Website', 'url', 250)}
            <div className="flex items-start gap-3">
              <Checkbox
                className="mt-0.5"
                id={id + 'address'}
                checked={contact.includeAddress}
                onCheckedChange={(value) => change({ includeAddress: value === true })}
              />
              <div className="grid gap-1">
                <Label className="cursor-pointer leading-5" htmlFor={id + 'address'}>
                  Include office address
                </Label>
                <p className="text-sm text-nw-text-3">{COMPANY.addressOneLine}</p>
              </div>
            </div>
            <p className="border-t border-nw-line pt-4 text-sm text-nw-text-3">
              {kind === 'staff'
                ? 'Include a name and at least one phone number or email address.'
                : 'Include at least one phone number or email address.'}{' '}
              Clear any other field to leave it off the card.
            </p>
          </DsCardBody>
        </DsCard>
        <ShareCard key={kind} card={card} contact={contact} kind={kind} />
      </div>
      {confirmDialog}
    </div>
  );
}
