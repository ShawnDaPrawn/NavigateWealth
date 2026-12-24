/**
 * Resolve the configured policy columns before reading default field ids.
 * A saved row can contain both the edited field and an older copy under
 * its reporting key. The field wins, just as on the adviser's overview.
 */
export interface AmountField {
  id: string;
  name?: unknown;
  keyId?: unknown;
}

export function policyAmounts(
  category: string,
  data: Record<string, unknown>,
  fields?: readonly AmountField[],
): Record<string, unknown> {
  if (!fields?.length) return data;
  const out = { ...data };
  for (const field of fields) {
    if (data[field.id] === undefined) continue;
    let key = typeof field.keyId === 'string' ? field.keyId : '';
    if (!key && category === 'estate_planning') {
      const label = String(field.name ?? '').trim();
      if (/^monthly (fee|premium)$/i.test(label)) key = 'estate_monthly_premium';
      if (/^annual (fee|premium)$/i.test(label)) key = 'estate_annual_fee';
    }
    if (!key || key === field.id || !/^(risk_|estate_|invest_|medical_aid_)/.test(key)) continue;
    // A column reused for a monthly benefit must never also count as
    // lump-sum cover through its old numbered id.
    if (/^(rp|ma|est|inv|inv_vol|inv_gua)_[2-9]$/.test(field.id)) delete out[field.id];
    out[key] = data[field.id];
  }
  return out;
}
