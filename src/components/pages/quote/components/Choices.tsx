/**
 * Choices: a row of answers of which one can be chosen, in the quote forms.
 *
 * The `Label` above the row gives it its name (`ui/label`), and each answer
 * says whether it is the chosen one, not by its colour alone.
 */
import { cn } from '../../../ui/utils';

type Answer = string | boolean;

const LOOKS = {
  chips: {
    row: 'flex flex-wrap gap-2',
    answer: 'px-3.5 py-2 rounded-lg border text-sm',
    chosen: 'border-primary bg-primary/10 text-primary',
  },
  small: {
    row: 'flex flex-wrap gap-2',
    answer: 'px-3 py-1.5 rounded-lg border text-xs',
    chosen: 'border-primary bg-primary/10 text-primary',
  },
  boxes: {
    row: 'grid grid-cols-2 gap-2',
    answer: 'flex items-center justify-center p-3 rounded-xl border-2 text-sm',
    chosen: 'border-primary/50 bg-primary/[0.03] text-gray-900',
  },
  list: {
    row: 'space-y-2',
    answer: 'w-full flex items-center gap-3 p-3 rounded-xl border-2 text-left text-sm',
    chosen: 'border-primary/50 bg-primary/[0.03] text-gray-900',
  },
};

/** The round mark before an answer in a list. */
function Mark({ chosen }: { chosen: boolean }) {
  return (
    <div
      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
        chosen ? 'border-primary' : 'border-gray-300'
      }`}
    >
      {chosen && <div className="w-2 h-2 rounded-full bg-primary" />}
    </div>
  );
}

interface ChoicesProps<T extends Answer> {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: Answer | null | undefined;
  onChange: (value: T) => void;
  look?: keyof typeof LOOKS;
  className?: string;
}

export function Choices<T extends Answer>({
  options,
  value,
  onChange,
  look = 'chips',
  className,
}: ChoicesProps<T>) {
  const styles = LOOKS[look];
  return (
    <div role="group" className={cn(styles.row, className)}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`${styles.answer} font-medium transition-all ${
            option.value === value
              ? styles.chosen
              : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
          }`}
        >
          {look === 'list' && <Mark chosen={option.value === value} />}
          {option.label}
        </button>
      ))}
    </div>
  );
}
