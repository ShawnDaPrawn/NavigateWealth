/**
 * Step3Objective of the investment quote wizard. One step slice —
 * see InvestmentQuoteWizard.tsx for the state machine.
 */
import { Label } from '../../../../ui/label';
import {
  OBJECTIVE_OPTIONS,
  TIME_HORIZON_OPTIONS,
  RISK_COMFORT_OPTIONS,
  type ObjectiveState,
} from './model';
import { Choices } from '../Choices';

export function Step3Objective({
  objective,
  onChange,
}: {
  objective: ObjectiveState;
  onChange: (o: ObjectiveState) => void;
}) {
  const update = (field: keyof ObjectiveState, value: string) => {
    onChange({ ...objective, [field]: value });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">What is this investment for?</h2>
        <p className="text-sm text-gray-500">
          Help us understand your goals so we can recommend the right approach.
        </p>
      </div>

      {/* Primary objective */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Primary objective <span className="text-red-500">*</span>
        </Label>
        <div role="group" className="grid gap-2">
          {OBJECTIVE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={objective.primary_objective === opt.value}
              onClick={() => update('primary_objective', opt.value)}
              className={`flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all ${
                objective.primary_objective === opt.value
                  ? 'border-primary/50 bg-primary/[0.03]'
                  : 'border-gray-200 bg-white hover:border-gray-300'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                  objective.primary_objective === opt.value ? 'border-primary' : 'border-gray-300'
                }`}
              >
                {objective.primary_objective === opt.value && (
                  <div className="w-2 h-2 rounded-full bg-primary" />
                )}
              </div>
              <span className="text-sm font-medium text-gray-900">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Time horizon */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Time horizon <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={TIME_HORIZON_OPTIONS}
          value={objective.time_horizon}
          onChange={(value) => update('time_horizon', value)}
        />
      </div>

      {/* Risk comfort */}
      <div className="space-y-2">
        <Label className="text-sm font-medium text-gray-700">
          Risk comfort level <span className="text-red-500">*</span>
        </Label>
        <Choices
          options={RISK_COMFORT_OPTIONS}
          value={objective.risk_comfort}
          onChange={(value) => update('risk_comfort', value)}
        />
      </div>
    </div>
  );
}

// ── Step 4: Financial Snapshot ───────────────────────────────────────────────────
