/**
 * Step3Budget of the employee benefits quote wizard. One step slice —
 * see EmployeeBenefitsQuoteWizard.tsx for the state machine.
 */
import { CurrencyInputField } from '../../../../ui/currency-input';
import { Label } from '../../../../ui/label';
import { HelpCircle } from 'lucide-react';
import {
  COMPULSORY_OPTIONS,
  CONTRIBUTION_STRUCTURE_OPTIONS,
  formatCurrency,
  type BudgetState,
} from './model';
import { Choices } from '../Choices';

export function Step3Budget({
  budget,
  onChange,
}: {
  budget: BudgetState;
  onChange: (b: BudgetState) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">
          What is your intended monthly budget?
        </h2>
        <p className="text-sm text-gray-500">
          An estimate helps your adviser right-size the proposal.
        </p>
      </div>

      {/* Monthly budget */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium text-gray-700">
          Estimated total monthly budget for employee benefits{' '}
          <span className="text-red-500">*</span>
        </Label>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <CurrencyInputField
              placeholder="25,000"
              value={budget.monthly_budget}
              onChange={(e) =>
                onChange({ ...budget, monthly_budget: formatCurrency(e.target.value) })
              }
              disabled={budget.budget_adviser_assist}
              className="bg-white border-gray-300 h-11"
            />
          </div>
          <button
            type="button"
            aria-pressed={!!budget.budget_adviser_assist}
            onClick={() =>
              onChange({
                ...budget,
                budget_adviser_assist: !budget.budget_adviser_assist,
                monthly_budget: !budget.budget_adviser_assist ? '' : budget.monthly_budget,
              })
            }
            className={`text-xs px-3 py-2.5 rounded-lg border font-medium whitespace-nowrap transition-all ${
              budget.budget_adviser_assist
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300'
            }`}
          >
            <HelpCircle className="h-3 w-3 inline mr-1" />
            Adviser guidance
          </button>
        </div>
      </div>

      {/* Contribution structure */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Contribution structure preference <span className="text-red-500">*</span>
        </Label>
        <Choices
          look="list"
          options={CONTRIBUTION_STRUCTURE_OPTIONS}
          value={budget.contribution_structure}
          onChange={(value) => onChange({ ...budget, contribution_structure: value })}
        />
      </div>

      {/* Compulsory */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Are benefits compulsory for all staff? <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={COMPULSORY_OPTIONS}
          value={budget.compulsory_for_all}
          onChange={(value) => onChange({ ...budget, compulsory_for_all: value })}
        />
      </div>
    </div>
  );
}
