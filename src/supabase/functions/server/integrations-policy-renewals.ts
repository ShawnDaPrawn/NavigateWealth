/**
 * Which policies renew, and when: every active policy with an inception date
 * (a field typed `date_inception`, or named like inception, commencement or
 * start date), read against each product's structure. The calendar
 * (`GET /integrations/policy-renewals`) and the renewal alerts in To-Do
 * (`POST /tasks/renewal-alerts/scan`) both read it.
 */
import { DEFAULT_SCHEMAS } from './default-schemas.ts';
import { isValidDate } from './integrations-field-utils.ts';
import type { KvSchema, PolicyRenewal, SchemaField } from './integrations-types.ts';

/**
 * @param allPoliciesEntries every client's stored policies (`policies:client:*`, an array each)
 * @param customSchemas the saved product structures (`config:schema:*`)
 */
export function collectPolicyRenewals(
  allPoliciesEntries: unknown[],
  customSchemas: unknown[],
): PolicyRenewal[] {
  const schemaMap: Record<string, SchemaField[]> = {};

  for (const schema of customSchemas) {
    const s = schema as KvSchema;
    if (s && s.categoryId && s.fields) {
      schemaMap[s.categoryId] = s.fields;
    }
  }

  for (const [catId, schema] of Object.entries(DEFAULT_SCHEMAS)) {
    if (!schemaMap[catId] && (schema as { fields?: SchemaField[] }).fields) {
      schemaMap[catId] = (schema as { fields: SchemaField[] }).fields;
    }
  }

  const inceptionFieldMap: Record<string, { fieldId: string; fieldName: string }[]> = {};
  for (const [catId, fields] of Object.entries(schemaMap)) {
    const inceptionFields: { fieldId: string; fieldName: string }[] = [];
    for (const field of fields) {
      const fieldType = (field.type || '').toLowerCase();
      const fieldName = (field.name || '').toLowerCase();

      if (
        fieldType === 'date_inception' ||
        fieldName.includes('inception') ||
        fieldName.includes('commencement') ||
        fieldName.includes('start date') ||
        (fieldName === 'anniversary date' && catId.includes('retirement'))
      ) {
        inceptionFields.push({ fieldId: field.id, fieldName: field.name });
      }
    }
    if (inceptionFields.length > 0) {
      inceptionFieldMap[catId] = inceptionFields;
    }
  }

  const renewals: PolicyRenewal[] = [];

  const categoryLabels: Record<string, string> = {
    risk_planning: 'Risk Planning',
    medical_aid: 'Medical Aid',
    retirement_planning: 'Retirement Planning',
    retirement_pre: 'Pre-Retirement',
    retirement_post: 'Post-Retirement (Living Annuity)',
    retirement_post_fixed: 'Post-Retirement (Fixed Annuity)',
    investments: 'Investments',
    investments_voluntary: 'Voluntary Investments',
    investments_guaranteed: 'Guaranteed Investments',
    employee_benefits: 'Employee Benefits',
    employee_benefits_risk: 'Employee Benefits (Risk)',
    employee_benefits_retirement: 'Employee Benefits (Retirement)',
    tax_planning: 'Tax Planning',
    estate_planning: 'Estate Planning',
  };

  for (const policies of allPoliciesEntries) {
    if (!Array.isArray(policies)) continue;

    for (const policy of policies) {
      if (!policy || !policy.data || policy.archived) continue;

      const catId = policy.categoryId;

      const fieldsToCheck = inceptionFieldMap[catId] || [];

      const schemaFields = schemaMap[catId] || [];

      let inceptionDate: string | null = null;
      let inceptionFieldName: string = 'Date of Inception';

      for (const { fieldId, fieldName } of fieldsToCheck) {
        const val = policy.data[fieldId];
        if (val && isValidDate(val)) {
          inceptionDate = val;
          inceptionFieldName = fieldName;
          break;
        }
      }

      if (!inceptionDate) {
        for (const field of schemaFields) {
          const fieldType = (field.type || '').toLowerCase();
          if (fieldType === 'date_inception') {
            const val = policy.data[field.id];
            if (val && isValidDate(val)) {
              inceptionDate = val;
              inceptionFieldName = field.name || 'Date of Inception';
              break;
            }
          }
        }
      }

      if (!inceptionDate) continue;

      let policyNumber = '';
      for (const field of schemaFields) {
        const fn = (field.name || '').toLowerCase();
        if (
          fn.includes('policy number') ||
          fn.includes('policy no') ||
          fn.includes('reference')
        ) {
          policyNumber = policy.data[field.id] || '';
          if (policyNumber) break;
        }
      }

      renewals.push({
        clientId: policy.clientId,
        policyId: policy.id,
        providerName: policy.providerName || 'Unknown Provider',
        categoryId: catId,
        categoryLabel: categoryLabels[catId] || catId,
        policyNumber,
        inceptionDate,
        inceptionFieldName,
      });
    }
  }
  return renewals;
}

const DAY = 86_400_000;
const utcDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The next anniversary of an inception date on or after `today` (YYYY-MM-DD),
 * and how many days away it is. 29 February falls on 28 February in other years.
 */
export function nextAnniversary(
  inceptionDate: string,
  today = new Date(),
): { date: string; daysUntil: number } | null {
  const inception = new Date(inceptionDate);
  if (Number.isNaN(inception.getTime())) return null;
  const month = inception.getUTCMonth();
  const day = inception.getUTCDate();
  const on = (year: number) => {
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(year, month, Math.min(day, last));
  };
  const start = utcDay(today);
  let year = Math.max(today.getUTCFullYear(), inception.getUTCFullYear() + 1);
  if (on(year) < start) year += 1;
  const at = on(year);
  return { date: ymd(at), daysUntil: Math.round((at - start) / DAY) };
}
