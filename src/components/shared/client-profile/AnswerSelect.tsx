import { shownAnswer, type AnswerOption } from '../../../shared/client-profile';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

interface AnswerSelectProps {
  id: string;
  options: readonly AnswerOption[];
  /** As the record holds it, in whichever spelling. */
  answer: unknown;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}

/** A question of the client's record that is answered with one choice from a list. */
export function AnswerSelect({
  id,
  options,
  answer,
  onChange,
  placeholder,
  className,
}: AnswerSelectProps) {
  const shown = shownAnswer(options, answer);
  return (
    <Select value={shown.value} onValueChange={onChange}>
      <SelectTrigger id={id} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {shown.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
