/**
 * Step4Workforce of the employee benefits quote wizard. One step slice —
 * see EmployeeBenefitsQuoteWizard.tsx for the state machine.
 */
import { Label } from '../../../../ui/label';
import { AGE_BAND_OPTIONS, WORKFORCE_TYPE_OPTIONS, type WorkforceState } from './model';
import { Choices } from '../Choices';
import { YES_OR_NO } from '../yesOrNo';

export function Step4Workforce({
  workforce,
  onChange,
}: {
  workforce: WorkforceState;
  onChange: (w: WorkforceState) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">Workforce overview</h2>
        <p className="text-sm text-gray-500">
          A high-level view of your workforce helps your adviser structure the right solution.
        </p>
      </div>

      {/* Average age band */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Average employee age band <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={AGE_BAND_OPTIONS}
          value={workforce.average_age_band}
          onChange={(value) => onChange({ ...workforce, average_age_band: value })}
        />
      </div>

      {/* Workforce type */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Are employees primarily: <span className="text-red-500">*</span>
        </Label>
        <Choices
          look="boxes"
          className="grid-cols-1 sm:grid-cols-3"
          options={WORKFORCE_TYPE_OPTIONS}
          value={workforce.workforce_type}
          onChange={(value) => onChange({ ...workforce, workforce_type: value })}
        />
      </div>

      {/* Existing benefits */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Do you currently have any employee benefits in place?{' '}
          <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={YES_OR_NO}
          value={workforce.has_existing_benefits}
          onChange={(value) =>
            onChange({
              ...workforce,
              has_existing_benefits: value,
              existing_benefits_description: value ? workforce.existing_benefits_description : '',
            })
          }
          look="boxes"
        />
      </div>

      {workforce.has_existing_benefits === true && (
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-gray-600">
            Briefly describe current arrangement <span className="text-gray-400">(optional)</span>
          </Label>
          <textarea
            placeholder="e.g. Group RA with Old Mutual, basic group life cover"
            value={workforce.existing_benefits_description}
            onChange={(e) =>
              onChange({ ...workforce, existing_benefits_description: e.target.value })
            }
            rows={3}
            className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary resize-none"
          />
        </div>
      )}
    </div>
  );
}
