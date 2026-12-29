/**
 * Step 2 (unsure) — what the client wants help deciding.
 *
 * Split out of `RetirementQuoteWizard.tsx` (1,407 lines) on the same pattern as
 * the medical aid wizard: each step was already a self-contained function with
 * its own props; only its address changed.
 */
import { Label } from '../../../../ui/label';
import { type NotSureState } from './model';
import { Choices } from '../Choices';
import { YES_OR_NO } from '../yesOrNo';

export function Step2NotSure({
  state,
  onChange,
}: {
  state: NotSureState;
  onChange: (s: NotSureState) => void;
}) {
  return (
    <div className="space-y-4">
      {/* Currently employed */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Are you currently employed? <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={YES_OR_NO}
          value={state.currently_employed}
          onChange={(value) => onChange({ ...state, currently_employed: value })}
          look="boxes"
        />
      </div>

      {/* Leaving employer fund */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Are you leaving an employer fund? <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={YES_OR_NO}
          value={state.leaving_employer_fund}
          onChange={(value) => onChange({ ...state, leaving_employer_fund: value })}
          look="boxes"
        />
      </div>

      {/* Monthly contributions */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Would you like to make new contributions monthly? <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
            { value: 'not_sure', label: 'Not sure' },
          ]}
          value={state.want_monthly_contributions}
          onChange={(value) => onChange({ ...state, want_monthly_contributions: value })}
        />
      </div>
    </div>
  );
}
