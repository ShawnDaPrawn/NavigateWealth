/**
 * What the forms page and a form's own page share: which forms are listed,
 * what each is called, its date, the address of a form's page, and the
 * details a chosen client fills in.
 */
import type { FormPack } from '../../api';
import type { FormDefinition } from '../../types';
import { generatePreviewData } from '../../utils';
import { ADDRESSEE, ADDRESS_LINES } from '../../templates/letterFor';
import { sameAnswer } from '@/shared/client-profile';
import { OTHER_NAMES, SAME_AS_HOME, recordValues, type PickedClient } from './clientRecord';

export type { PickedClient } from './clientRecord';

/**
 * The forms page lists the practice's forms and letters. The Legal rows are
 * the old sources of the public legal pages: they are managed in Compliance ›
 * Legal and are not forms anyone fills in.
 */
export const isLibraryForm = (form: Pick<FormDefinition, 'category'>) => form.category !== 'Legal';

export const isArchived = (form: FormDefinition) => form.status === 'archived';

/** A PDF uploaded as the provider made it, not built here. */
export const isUploaded = (form: Pick<FormDefinition, 'renderer'>) => form.renderer === 'uploaded';

const byName = (a: FormDefinition, b: FormDefinition) =>
  a.name.localeCompare(b.name, 'en-ZA', { sensitivity: 'base' });

/**
 * Forms in the order they print together, in one PDF or a pack: the
 * practice's own first, then the providers' uploaded PDFs, each by name.
 */
export function inPrintOrder(forms: FormDefinition[]): FormDefinition[] {
  const named = [...forms].sort(byName);
  return [...named.filter((form) => !isUploaded(form)), ...named.filter(isUploaded)];
}

/** A pack's name, and how many forms it holds: as the server keeps them. */
export const PACK_NAME_MAX = 120;
export const PACK_FORMS_MIN = 2;
export const PACK_FORMS_MAX = 40;

/** What a form is, in a word or two. */
export const kindOf = (form: FormDefinition) =>
  form.renderer === 'letter' ? 'Letter' : isUploaded(form) ? 'Uploaded PDF' : 'Built form';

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

/** The largest PDF upload: the request carries it as base64, a third larger. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** "allan-gray_application form.pdf" → "allan gray application form". */
export const nameFromFile = (fileName: string) =>
  fileName
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Identity number", "Identity number and Email address", "A, B and C". */
export function listOf(labels: string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/**
 * A sentence led by what it is about, when several forms are filled together:
 * "Allan Gray application: filled 1 of 2 linked boxes…".
 */
export function ledBy(label: string | undefined, sentence: string): string {
  if (!label) return sentence;
  return `${label}: ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
}

/** A file name for a download of these forms. */
export function downloadTitle(
  forms: FormDefinition[],
  client: PickedClient | null,
  /** A pack's name, which names its PDF. */
  packName?: string,
): string {
  const what = packName ?? (forms.length === 1 ? forms[0].name : `${forms.length} forms`);
  const who = client ? ` - ${`${client.firstName} ${client.lastName}`.trim()}` : '';
  return `${what}${who}`;
}

/** The details a form fills from the chosen client, or blank details for none. */
export function prefillData(client: PickedClient | null): Record<string, unknown> {
  if (!client) return generatePreviewData();

  // The record keys fill the boxes a form links to the client record; the
  // other names fill a table's cells, a letter's {{client.name}} and the like.
  const record = recordValues(client);
  // An address without its street is none. Some files name a town as its own suburb.
  const addressOf = (street: string | undefined, ...rest: (string | undefined)[]) =>
    street ? [...new Set([street, ...rest])].filter(Boolean) : [];
  const home = addressOf(
    record.profile_residential_address_line1,
    record.profile_residential_address_line2,
    record.profile_residential_suburb,
    record.profile_residential_city,
    record.profile_residential_postal_code,
  );
  // Post goes to the postal address of a client who gave one.
  const { profile_postal_address: box } = record;
  const [address, country] =
    box && box !== SAME_AS_HOME
      ? [
          addressOf(box, record.profile_postal_city, record.profile_postal_code),
          record.profile_postal_country,
        ]
      : [home, record.profile_residential_country];

  return {
    ...generatePreviewData(
      {
        firstName: record.profile_first_name ?? '',
        lastName: record.profile_last_name ?? '',
        email: record.profile_email ?? '',
        idNumber: record.profile_id_number || record.profile_passport_number || '',
        profile: {
          dateOfBirth: record.profile_date_of_birth ?? '',
          gender: record.profile_gender ?? '',
          maritalStatus: record.profile_marital_status ?? '',
          phone: record.profile_phone_number ?? '',
          address: home.join(', '),
        },
      },
      { name: '', email: '', phone: '', title: '', licenseNumber: '' },
    ),
    ...Object.fromEntries(
      Object.entries(OTHER_NAMES).map(([name, key]) => [name, record[key] ?? '']),
    ),
    ...record,
    [ADDRESSEE]: [record.profile_title, record.profile_full_name].filter(Boolean).join(' '),
    [ADDRESS_LINES]: [
      ...address,
      ...(address.length > 0 && country && !sameAnswer(country, 'South Africa') ? [country] : []),
    ].join('\n'),
  };
}

/** What a pack holds, as its row says it. */
export function packSummary(pack: FormPack, forms: FormDefinition[], formsReady: boolean) {
  const named = pack.formIds.flatMap((id) => {
    const form = forms.find((f) => f.id === id);
    return form ? [form.name] : [];
  });
  const gone = formsReady ? pack.formIds.length - named.length : 0;
  const count = `${pack.formIds.length} forms`;
  return {
    meta: gone > 0 ? `${count} · ${gone} no longer on the forms page` : count,
    names: named.join(', '),
  };
}
