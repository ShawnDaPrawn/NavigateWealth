/**
 * A client's details as record keys, for filling a form from the client's
 * record.
 *
 * Client records come in two shapes in production. Most nest their details
 * under `personalInformation` (`cellphone`, ID numbers inside
 * `identityDocuments`); records edited on the profile page keep them flat
 * (`phoneNumber`, `idNumber`, `residentialAddressLine1`). Some hold both: the
 * flat field wins, as in `normalizeClientProfileKv`, because the profile page
 * writes it and the nested copy can be stale. A detail missing from both is
 * left out, so the form's box stays blank.
 */
import {
  GENDER_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  PROVINCE_OPTIONS,
  answerLabel,
} from '@/shared/client-profile';
import type { FormBlock } from '../../builder/types';
import { isRecordKey } from '../../builder/gridFields';

/** The client the picker returns. */
export interface PickedClient {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  idNumber?: string;
  profile?: Record<string, unknown>;
}

type Obj = Record<string, unknown>;

const asObj = (value: unknown): Obj =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {};

/** The first value that is a string with something in it, trimmed. */
function pick(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return '';
}

/** The number of the first identity document of one of these types. */
function documentNumber(documents: unknown, types: string[]): string {
  if (!Array.isArray(documents)) return '';
  for (const type of types) {
    const found = documents.find((doc) => asObj(doc).type === type);
    const number = pick(asObj(found).number);
    if (number) return number;
  }
  return '';
}

/** The picker fills a missing first name with "Unknown": not a name. */
const realName = (value: string) => (value === 'Unknown' ? '' : value);

/** Every record key this client has a value for. */
export function recordValues(client: PickedClient): Record<string, string> {
  const flat = asObj(client.profile);
  const nested = asObj(flat.personalInformation);
  const contact = asObj(flat.contactInformation);
  const address = asObj(flat.residentialAddress);
  const from = (name: string) => pick(flat[name], nested[name]);
  const documents = [nested.identityDocuments, flat.identityDocuments];

  const first = pick(from('firstName'), realName(client.firstName));
  const last = pick(from('lastName'), client.lastName);
  const values: Record<string, string> = {
    profile_title: from('title'),
    profile_first_name: first,
    profile_middle_name: from('middleName'),
    profile_last_name: last,
    profile_full_name: [first, last].filter(Boolean).join(' '),
    profile_date_of_birth: from('dateOfBirth'),
    profile_gender: answerLabel(GENDER_OPTIONS, from('gender')),
    profile_nationality: from('nationality'),
    profile_marital_status: answerLabel(MARITAL_STATUS_OPTIONS, from('maritalStatus')),
    // Never the picker's own idNumber: it falls back to a passport number.
    profile_id_number: pick(
      from('idNumber'),
      ...documents.map((docs) => documentNumber(docs, ['national-id'])),
    ),
    profile_passport_number: pick(
      from('passportNumber'),
      ...documents.map((docs) => documentNumber(docs, ['passport'])),
    ),
    profile_tax_number: from('taxNumber'),
    profile_email: pick(from('email'), client.email),
    profile_secondary_email: from('secondaryEmail'),
    // The profile page's phoneNumber is the nested cellphone.
    profile_phone_number: pick(
      flat.phoneNumber,
      flat.cellphone,
      nested.cellphone,
      nested.phoneNumber,
      contact.cellphone,
      contact.phone,
    ),
    profile_alternative_phone: from('alternativePhone'),
    profile_residential_address_line1: pick(from('residentialAddressLine1'), address.streetAddress),
    profile_residential_address_line2: from('residentialAddressLine2'),
    profile_residential_suburb: pick(from('residentialSuburb'), address.suburb),
    profile_residential_city: pick(from('residentialCity'), address.city),
    profile_residential_province: answerLabel(
      PROVINCE_OPTIONS,
      pick(from('residentialProvince'), address.province),
    ),
    profile_residential_postal_code: pick(from('residentialPostalCode'), address.postalCode),
    profile_residential_country: pick(from('residentialCountry'), address.country),
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value));
}

/** One box on the forms that fills from the client record. */
export interface RecordBox {
  key: string;
  label: string;
}

/**
 * The boxes these blocks fill from the client record, one per key, named by
 * the first question that asks for it.
 */
export function recordBoxes(blocksOfForms: FormBlock[][]): RecordBox[] {
  const boxes = new Map<string, string>();
  for (const blocks of blocksOfForms) {
    for (const block of blocks) {
      const fields = asObj(block.data).fields;
      if (!Array.isArray(fields)) continue;
      for (const field of fields) {
        const { key, label } = asObj(field);
        if (typeof key !== 'string' || !isRecordKey(key) || boxes.has(key)) continue;
        boxes.set(key, pick(label) || key);
      }
    }
  }
  return [...boxes].map(([key, label]) => ({ key, label }));
}
