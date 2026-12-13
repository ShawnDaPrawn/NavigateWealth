/**
 * The questionnaire's form parts: a question with its label, hint and
 * message, a row of choice cards, a yes-or-no, and the inputs.
 *
 * Every control is at least 44px tall on a phone and nothing depends on
 * hover (GUIDELINES §8.7). A choice is a real radio button, so it works with
 * a keyboard and a screen reader says which is chosen.
 */
import { useId, type ReactNode } from 'react';
import { AlertCircle, Check } from 'lucide-react';

import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { cn } from '../../ui/utils';
import type { Option } from './labels';

interface QuestionProps {
  label: string;
  /** One line under the label. */
  hint?: string;
  /** What is still to be answered, shown once the person has tried to go on. */
  message?: string;
  /** The id of the control the label is for. Left out for a group of choices. */
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}

export function Question({ label, hint, message, htmlFor, children, className }: QuestionProps) {
  return (
    <div className={cn('space-y-2', className)}>
      <div>
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm font-medium text-gray-900">
            {label}
          </Label>
        ) : (
          <p className="text-sm font-medium text-gray-900">{label}</p>
        )}
        {hint ? <p className="mt-0.5 text-sm text-gray-600">{hint}</p> : null}
      </div>
      {children}
      {message ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </p>
      ) : null}
    </div>
  );
}

interface ChoiceCardsProps<T extends string> {
  label: string;
  hint?: string;
  message?: string;
  options: ReadonlyArray<Option<T>>;
  value: T | '';
  onChange: (value: T) => void;
  /** Side by side on a desktop. A long list stays in one column. */
  columns?: 1 | 2 | 3;
}

const COLUMNS = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' } as const;

export function ChoiceCards<T extends string>({
  label,
  hint,
  message,
  options,
  value,
  onChange,
  columns = 1,
}: ChoiceCardsProps<T>) {
  const name = useId();
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-gray-900">{label}</legend>
      {hint ? <p className="text-sm text-gray-600">{hint}</p> : null}
      <div className={cn('grid gap-2', COLUMNS[columns])}>
        {options.map((option) => {
          const chosen = option.value === value;
          return (
            <label
              key={option.value}
              className={cn(
                'flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors',
                'focus-within:ring-2 focus-within:ring-purple-500 focus-within:ring-offset-1',
                chosen
                  ? 'border-purple-600 bg-purple-50'
                  : 'border-gray-200 bg-white hover:border-gray-300',
              )}
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={chosen}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className={cn(
                  'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                  chosen
                    ? 'border-purple-600 bg-purple-600 text-white'
                    : 'border-gray-300 bg-white',
                )}
              >
                {chosen ? <Check className="size-3.5" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-900">{option.label}</span>
                {option.hint ? (
                  <span className="mt-0.5 block text-sm text-gray-600">{option.hint}</span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
      {message ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </p>
      ) : null}
    </fieldset>
  );
}

const YES_NO: Option<'yes' | 'no'>[] = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

interface YesNoQuestionProps {
  label: string;
  hint?: string;
  message?: string;
  value: boolean | null;
  onChange: (value: boolean) => void;
}

export function YesNoQuestion({ label, hint, message, value, onChange }: YesNoQuestionProps) {
  return (
    <ChoiceCards
      label={label}
      hint={hint}
      message={message}
      options={YES_NO}
      value={value === null ? '' : value ? 'yes' : 'no'}
      onChange={(answer) => onChange(answer === 'yes')}
      columns={2}
    />
  );
}

/** 44px on a phone, the kit's 40px on a desktop. */
const CONTROL = 'h-[44px] text-[16px] sm:h-10 sm:text-sm';

interface TextQuestionProps {
  label: string;
  hint?: string;
  message?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  type?: 'text' | 'date';
  autoComplete?: string;
  inputMode?: 'text' | 'numeric';
  placeholder?: string;
  className?: string;
}

export function TextQuestion({
  label,
  hint,
  message,
  value,
  onChange,
  maxLength,
  type = 'text',
  autoComplete = 'off',
  inputMode,
  placeholder,
  className,
}: TextQuestionProps) {
  const id = useId();
  return (
    <Question label={label} hint={hint} message={message} htmlFor={id} className={className}>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        aria-invalid={message ? true : undefined}
        className={CONTROL}
      />
    </Question>
  );
}

interface LongTextQuestionProps {
  label: string;
  hint?: string;
  message?: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  rows?: number;
  autoComplete?: string;
}

export function LongTextQuestion({
  label,
  hint,
  message,
  value,
  onChange,
  maxLength,
  rows = 3,
  autoComplete = 'off',
}: LongTextQuestionProps) {
  const id = useId();
  return (
    <Question label={label} hint={hint} message={message} htmlFor={id}>
      <Textarea
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={maxLength}
        rows={rows}
        autoComplete={autoComplete}
        aria-invalid={message ? true : undefined}
        className="text-[16px] sm:text-sm"
      />
    </Question>
  );
}
