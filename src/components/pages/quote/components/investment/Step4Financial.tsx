/**
 * Step4Financial of the investment quote wizard. One step slice —
 * see InvestmentQuoteWizard.tsx for the state machine.
 */
import { Input } from '../../../../ui/input';
import { CurrencyInputField } from '../../../../ui/currency-input';
import { Label } from '../../../../ui/label';
import { TAX_BRACKET_OPTIONS, formatCurrency, type FinancialState } from './model';
import { Choices } from '../Choices';
import { YES_OR_NO } from '../yesOrNo';

export function Step4Financial({
  financial,
  onChange,
}: {
  financial: FinancialState;
  onChange: (f: FinancialState) => void;
}) {
  const update = (field: keyof FinancialState, value: unknown) => {
    onChange({ ...financial, [field]: value });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">A few quick financial details</h2>
        <p className="text-sm text-gray-500">
          This helps us assess suitability and recommend the right investment structure.
        </p>
      </div>

      {/* Gross monthly income */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-gray-700">
          Gross monthly income <span className="text-red-500">*</span>
        </Label>
        <CurrencyInputField
          placeholder="45,000"
          value={financial.income_gross_monthly}
          onChange={(e) => update('income_gross_monthly', formatCurrency(e.target.value))}
          className="bg-white border-gray-300 h-11"
        />
      </div>

      {/* Net monthly income */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-gray-700">
          Net monthly income <span className="text-red-500">*</span>
        </Label>
        <CurrencyInputField
          placeholder="32,000"
          value={financial.income_net_monthly}
          onChange={(e) => update('income_net_monthly', formatCurrency(e.target.value))}
          className="bg-white border-gray-300 h-11"
        />
      </div>

      {/* Existing investments */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-gray-700">Existing investments (optional)</Label>
        <Input
          type="text"
          placeholder="e.g. Unit trust with Allan Gray, TFSA with Sygnia"
          value={financial.existing_investments}
          onChange={(e) => update('existing_investments', e.target.value)}
          className="bg-white border-gray-300 h-11"
        />
      </div>

      {/* Retirement annuity */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Do you currently have a retirement annuity?
        </Label>
        <Choices
          options={YES_OR_NO}
          value={financial.has_retirement_annuity}
          onChange={(value) => update('has_retirement_annuity', value)}
          look="boxes"
        />
      </div>

      {/* Tax bracket */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">Tax bracket (optional)</Label>
        <Choices
          options={TAX_BRACKET_OPTIONS}
          value={financial.tax_bracket}
          onChange={(value) => update('tax_bracket', value)}
        />
      </div>
    </div>
  );
}

// ── Step 5: Review & Submit ─────────────────────────────────────────────────────
