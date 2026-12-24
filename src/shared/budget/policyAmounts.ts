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

const RETIREMENT_CAPITAL = new Set([
  'retirement_fund_value',
  'retirement_current_value',
  'post_retirement_capital_value',
]);

/** A configured retirement field supersedes any copies saved under older
 * column IDs and reporting keys. Keep explicit zeroes and cleared amounts. */
function retirementAmounts(data: Record<string, unknown>, fields: readonly AmountField[]) {
  const out = { ...data };
  let mappedCapital = false;
  for (const { id, keyId } of fields) {
    if (data[id] === undefined || typeof keyId !== 'string' || !keyId) continue;
    // A remapped column must lose its default meaning even if its new
    // meaning is another amount (e.g. capital in the old premium column).
    if (/^(ret|ret_pre|ret_post)_(3|6)$/.test(id)) delete out[id];
    if (RETIREMENT_CAPITAL.has(keyId)) {
      if (!mappedCapital) {
        delete out.ret_3;
        delete out.ret_pre_3;
        delete out.ret_post_3;
        for (const key of RETIREMENT_CAPITAL) delete out[key];
        mappedCapital = true;
      }
      out[keyId] = data[id];
    } else if (keyId === 'retirement_monthly_contribution') {
      delete out.ret_6;
      delete out.ret_pre_6;
      out.retirement_monthly_contribution = data[id];
    }
  }
  return out;
}

export function policyAmounts(
  category: string,
  data: Record<string, unknown>,
  fields?: readonly AmountField[],
): Record<string, unknown> {
  if (!fields?.length) return data;
  if (
    category === 'retirement_pre' ||
    category === 'retirement_post' ||
    category === 'retirement_planning'
  ) {
    return retirementAmounts(data, fields);
  }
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
