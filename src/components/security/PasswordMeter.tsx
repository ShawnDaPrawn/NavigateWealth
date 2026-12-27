import { CheckCircle2 } from 'lucide-react';
import {
  getPasswordStrengthBarWidth,
  getPasswordStrengthColor,
  getPasswordStrengthLabel,
  validatePassword,
} from '../../utils/auth/passwordValidation';

/** The meter and the rules of sign-up and reset, which the server applies too. */
export function PasswordMeter({ password }: { password: string }) {
  const { score, isValid, requirements } = validatePassword(password);
  const { minLength, characterTypes, notCommon, notPredictable } = requirements;
  const rules = [
    [minLength, 'At least 12 characters'],
    [characterTypes >= 3, 'At least 3 of: uppercase, lowercase, numbers, special characters'],
    [notCommon && notPredictable, 'Not a common or predictable password'],
  ] as const;

  return (
    <div className="space-y-2 p-4 rounded-lg bg-gray-50 border border-gray-100">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-gray-600">Password Strength</span>
        <span className={`text-xs font-semibold ${getPasswordStrengthColor(score)}`}>
          {getPasswordStrengthLabel(score)}
        </span>
      </div>
      <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${isValid ? 'bg-green-500' : 'bg-amber-500'}`}
          style={{ width: getPasswordStrengthBarWidth(score) }}
        />
      </div>
      <ul className="text-xs text-gray-500 space-y-0.5 mt-1">
        {rules.map(([met, rule]) => (
          <li key={rule} className="flex items-center gap-1.5">
            <CheckCircle2
              className={`h-3 w-3 flex-shrink-0 ${met ? 'text-green-500' : 'text-gray-300'}`}
            />
            {rule}
          </li>
        ))}
      </ul>
    </div>
  );
}
