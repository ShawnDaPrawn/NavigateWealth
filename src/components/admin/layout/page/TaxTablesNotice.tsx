import { saToday } from '../../../../shared/compliance/calendar';
import { TAX_YEAR_END } from '../../../../shared/tax/taxPeriod';
import { TAX_YEAR } from '../../../../shared/tax/taxYear';
import { Notice } from './Notice';

/**
 * A result does not show how old the tax tables behind it are, so the screens
 * that work with them say so: from the day after the tax year ends until
 * `src/shared/tax/taxYear.ts` holds the new figures.
 */
export function TaxTablesNotice() {
  if (saToday() <= TAX_YEAR_END) return null;
  return (
    <Notice kind="attention" title="The tax figures used here are out of date.">
      They are for {TAX_YEAR.label}, which ended on {TAX_YEAR.endsOn}: check the current rates with
      SARS before you rely on a result.
    </Notice>
  );
}
