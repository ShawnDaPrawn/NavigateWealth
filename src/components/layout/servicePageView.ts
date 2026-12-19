/**
 * What an area page (Risk management, Medical aid, ...) shows, worked out
 * from the policies and the schema their fields follow.
 *
 * Kept apart from the components so it can be tested without rendering.
 * Guidelines refs: §7.1 (derived display state)
 */

import { rand } from '../portal/ui/money';
import { structuredFieldText } from '@/shared/policyFieldText';

export interface SchemaField {
  id: string;
  name: string;
  type: string;
  [key: string]: unknown;
}

export type PolicyRecord = Record<string, unknown> & {
  id?: string;
  categoryId?: string;
  providerName?: string;
  data?: Record<string, unknown>;
  archived?: boolean;
};

/** One group of policies on an area page, with the schema its fields follow. */
export interface AreaSection {
  id: string;
  title: string;
  subtitle?: string;
  emptyMessage?: string;
  policies: PolicyRecord[];
  schema: SchemaField[];
}

export interface Figure {
  label: string;
  value: string;
  meta?: string;
}

export interface PolicyRowView {
  key: string;
  name: string;
  detail: string;
  figures: Figure[];
}

const NUMBER_FIELD = /policy number|reference number|member number/i;
const DETAIL_FIELD = /product type|^plan$|tax type|purpose|fund type/i;
const PREMIUM_FIELD = /premium|contribution/i;

function amount(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[\s,R]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function plainText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const list = structuredFieldText(value);
  if (list !== null) return list;
  return typeof value === 'object' ? '' : String(value).trim();
}

/** "Life Cover" -> "Life cover": schema names are title case, the portal is not. */
export function sentenceCase(name: string): string {
  return name.replace(
    /(\s|\/)([A-Z])(?=[a-z])/g,
    (_m, sep: string, c: string) => sep + c.toLowerCase(),
  );
}

const currencyFields = (schema: SchemaField[]) => schema.filter((f) => f.type === 'currency');

/** Currency fields in the order an area page shows them: cover and value first, premium last. */
function orderedCurrencyFields(schema: SchemaField[]): SchemaField[] {
  const fields = currencyFields(schema);
  return [
    ...fields.filter((f) => !PREMIUM_FIELD.test(f.name)),
    ...fields.filter((f) => PREMIUM_FIELD.test(f.name)),
  ];
}

/**
 * A policy as one row: who it is with, what it is, its number, and up to two
 * of its amounts (the first cover or value it holds, then its premium).
 */
export function policyRowView(
  policy: PolicyRecord,
  schema: SchemaField[],
  index: number,
): PolicyRowView {
  const data = policy.data ?? {};
  const numberField = schema.find((f) => NUMBER_FIELD.test(f.name));
  const detailField = schema.find((f) => DETAIL_FIELD.test(f.name));
  const number = numberField ? plainText(data[numberField.id]) : '';
  const detail = detailField ? plainText(data[detailField.id]) : '';

  const held = orderedCurrencyFields(schema)
    .map((f) => ({ field: f, value: amount(data[f.id]) }))
    .filter((x): x is { field: SchemaField; value: number } => x.value !== null && x.value !== 0);
  const cover = held.find((x) => !PREMIUM_FIELD.test(x.field.name));
  const premium = held.find((x) => PREMIUM_FIELD.test(x.field.name));
  const figures = [cover, premium]
    .filter((x): x is { field: SchemaField; value: number } => !!x)
    .map((x) => ({ label: sentenceCase(x.field.name), value: rand(x.value) }));

  return {
    key: String(policy.id ?? index),
    name: String(policy.providerName || 'Provider not recorded'),
    detail: [detail, number && `Policy ${number}`].filter(Boolean).join(' · '),
    figures,
  };
}

/**
 * The figures across every policy on the page: each amount the schema holds,
 * added up, cover and value first and premium last. An amount no policy holds
 * is left out rather than shown as R 0.
 */
export function areaFigures(sections: AreaSection[], limit = 4): Figure[] {
  const totals = new Map<string, { total: number; count: number; premium: boolean }>();
  for (const section of sections) {
    for (const field of orderedCurrencyFields(section.schema)) {
      for (const policy of section.policies) {
        const value = amount(policy.data?.[field.id]);
        if (value === null || value === 0) continue;
        const entry = totals.get(field.name) ?? {
          total: 0,
          count: 0,
          premium: PREMIUM_FIELD.test(field.name),
        };
        entry.total += value;
        entry.count += 1;
        totals.set(field.name, entry);
      }
    }
  }
  const entries = [...totals.entries()];
  const ordered = [
    ...entries.filter(([, e]) => !e.premium),
    ...entries.filter(([, e]) => e.premium),
  ];
  const kept = ordered.length > limit ? [...ordered.slice(0, limit - 1), ordered.at(-1)!] : ordered;
  return kept.map(([label, e]) => ({
    label: sentenceCase(label),
    value: rand(e.total),
    meta: `Across ${e.count} ${e.count === 1 ? 'policy' : 'policies'}`,
  }));
}

/** "2 policies" / "No policies yet" for a section's header. */
export function sectionMeta(section: AreaSection): string {
  const n = section.policies.length;
  return n === 0 ? 'None held through us' : `${n} ${n === 1 ? 'policy' : 'policies'}`;
}
