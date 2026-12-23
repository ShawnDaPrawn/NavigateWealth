/**
 * The merge fields a Communication message can use.
 *
 * One list for the composer and the send. The composer used to offer fields
 * the send did not know, and clients would have read "{{advisor_name}}". Add a
 * field here only together with the data that fills it.
 */
export interface MergeValues {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

interface MergeField {
  name: string;
  label: string;
  value: (values: MergeValues) => string | undefined;
}

export const MERGE_FIELDS: readonly MergeField[] = [
  { name: 'first_name', label: 'First name', value: (v) => v.firstName },
  { name: 'surname', label: 'Surname', value: (v) => v.lastName },
  {
    name: 'full_name',
    label: 'Full name',
    value: (v) => [v.firstName, v.lastName].filter(Boolean).join(' '),
  },
  { name: 'email', label: 'Email', value: (v) => v.email },
  { name: 'phone', label: 'Phone', value: (v) => v.phone },
];

/** Whom the previews are addressed to. */
export const EXAMPLE_MERGE_VALUES: MergeValues = {
  firstName: 'John',
  lastName: 'Doe',
  email: 'john@example.com',
  phone: '+27 82 123 4567',
};

/** `{{name}}`, also with the spaces an editor may put inside the braces. */
const PLACEHOLDER = /\{\{(?:\s|&nbsp;)*([^{}]*?)(?:\s|&nbsp;)*\}\}/g;

const escapeValue = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function hasMergeField(text: string, name?: string): boolean {
  return [...text.matchAll(PLACEHOLDER)].some(([, found]) =>
    name ? found === name : MERGE_FIELDS.some((field) => field.name === found),
  );
}

/** Fill every known field. One the person has no value for becomes empty. */
export function fillMergeFields(
  text: string,
  values: MergeValues,
  format: 'text' | 'html' = 'text',
): string {
  return text.replace(PLACEHOLDER, (placeholder, name: string) => {
    const field = MERGE_FIELDS.find((candidate) => candidate.name === name);
    if (!field) return placeholder;
    const value = field.value(values) ?? '';
    return format === 'html' ? escapeValue(value) : value;
  });
}

/** Why a message cannot be sent as written, in words for the admin; null when it can. */
export function mergeFieldProblem(text: string): string | null {
  for (const [placeholder, name] of text.matchAll(PLACEHOLDER)) {
    if (!MERGE_FIELDS.some((field) => field.name === name)) {
      return `${placeholder} is not a merge field, so clients would see it as it is. Remove it.`;
    }
  }
  return null;
}
