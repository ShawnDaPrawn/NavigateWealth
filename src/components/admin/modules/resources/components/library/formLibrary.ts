/**
 * What the forms page and a form's own page share: which forms are listed,
 * what each is called, its date, the address of a form's page, and the
 * details a chosen client fills in.
 */
import type { FormDefinition } from '../../types';
import { generatePreviewData } from '../../utils';

/** A client chosen to fill a form, as the client picker gives them. */
export interface PickedClient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  idNumber?: string;
  profile?: Record<string, unknown>;
}

/**
 * The forms page lists the practice's forms and letters. The Legal rows are
 * the old sources of the public legal pages: they are managed in Compliance ›
 * Legal and are not forms anyone fills in.
 */
export const isLibraryForm = (form: FormDefinition) => form.category !== 'Legal';

export const isArchived = (form: FormDefinition) => form.status === 'archived';

/** What a form is, in a word or two. */
export const kindOf = (form: FormDefinition) =>
  form.renderer === 'letter' ? 'Letter' : 'Built form';

/** 18 Dec 2026 (GUIDELINES §8). Empty when there is no date. */
export function formatDay(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-ZA', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Address key for a form's page: one id, or several joined by commas. */
export const VIEW_PARAM = 'form';

/** The ids in ?form=, in order, each once. */
export function parseIds(value: string | null): string[] {
  if (!value) return [];
  return [...new Set(value.split(',').map((id) => id.trim()))].filter(Boolean);
}

/** A file name for a download of these forms. */
export function downloadTitle(forms: FormDefinition[], client: PickedClient | null): string {
  const what = forms.length === 1 ? forms[0].name : `${forms.length} forms`;
  const who = client ? ` - ${`${client.firstName} ${client.lastName}`.trim()}` : '';
  return `${what}${who}`;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The details a form fills from the chosen client, or blank details for none. */
export function prefillData(client: PickedClient | null): Record<string, unknown> {
  if (!client) return generatePreviewData();

  const profile = client.profile ?? {};
  const section = (name: string) =>
    (profile[name] && typeof profile[name] === 'object' ? profile[name] : {}) as Record<
      string,
      unknown
    >;
  const personal = section('personalInformation');
  const contact = section('contactInformation');
  const address = section('residentialAddress');
  const street = text(address.streetAddress);

  return generatePreviewData(
    {
      firstName: client.firstName,
      lastName: client.lastName,
      email: client.email,
      idNumber: client.idNumber || text(personal.idNumber) || text(personal.passportNumber),
      profile: {
        dateOfBirth: text(personal.dateOfBirth),
        gender: text(personal.gender),
        maritalStatus: text(personal.maritalStatus),
        phone: text(contact.cellphone) || text(contact.phone),
        address: street
          ? [street, text(address.suburb), text(address.city), text(address.postalCode)]
              .filter(Boolean)
              .join(', ')
          : '',
      },
    },
    { name: '', email: '', phone: '', title: '', licenseNumber: '' },
  );
}
