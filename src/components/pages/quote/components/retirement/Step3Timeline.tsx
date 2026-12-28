/**
 * Step 3 — retirement age and horizon.
 *
 * Split out of `RetirementQuoteWizard.tsx` (1,407 lines) on the same pattern as
 * the medical aid wizard: each step was already a self-contained function with
 * its own props; only its address changed.
 */
import { Input } from '../../../../ui/input';
import { NumberInputField } from '../../../../ui/number-input';
import { Label } from '../../../../ui/label';
import { type TimelineState } from './model';
import { Choices } from '../Choices';
import { YES_OR_NO } from '../yesOrNo';

export function Step3Timeline({
  timeline,
  onChange,
}: {
  timeline: TimelineState;
  onChange: (t: TimelineState) => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">When do you plan to retire?</h2>
        <p className="text-sm text-gray-500">
          This helps your adviser assess time horizon and product suitability.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label className="text-sm font-medium text-gray-700">
            Current age <span className="text-red-500">*</span>
          </Label>
          <NumberInputField
            placeholder="e.g. 38"
            value={timeline.current_age}
            onChange={(e) => onChange({ ...timeline, current_age: e.target.value })}
            className="bg-white border-gray-300 h-11"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-sm font-medium text-gray-700">
            Planned retirement age <span className="text-red-500">*</span>
          </Label>
          <NumberInputField
            placeholder="e.g. 65"
            value={timeline.planned_retirement_age}
            onChange={(e) => onChange({ ...timeline, planned_retirement_age: e.target.value })}
            className="bg-white border-gray-300 h-11"
          />
        </div>
      </div>

      {/* Member of a retirement fund */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Are you currently a member of any retirement fund?
        </Label>
        <Choices
          options={YES_OR_NO}
          value={timeline.member_of_retirement_fund}
          onChange={(value) =>
            onChange({
              ...timeline,
              member_of_retirement_fund: value,
              fund_details: value ? timeline.fund_details : '',
            })
          }
          look="boxes"
        />
      </div>

      {timeline.member_of_retirement_fund === true && (
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-gray-600">Which fund(s)?</Label>
          <Input
            type="text"
            placeholder="e.g. Old Mutual RA, Employer pension fund"
            value={timeline.fund_details}
            onChange={(e) => onChange({ ...timeline, fund_details: e.target.value })}
            className="bg-white border-gray-300 h-10"
          />
        </div>
      )}
    </div>
  );
}

// ── Step 4: Financial Snapshot ───────────────────────────────────────────────────
