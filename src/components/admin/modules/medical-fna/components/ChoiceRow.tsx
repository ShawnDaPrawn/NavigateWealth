/** A row of answers of which one is chosen, named by what they answer. */
export function ChoiceRow<Answer extends string | number>({
  name,
  options,
  chosen,
  onChoose,
  label = String,
}: {
  name: string;
  options: Answer[];
  chosen?: Answer;
  onChoose: (answer: Answer) => void;
  label?: (answer: Answer) => string;
}) {
  return (
    <div role="group" aria-label={name} className="grid grid-cols-3 gap-2">
      {options.map((option) => (
        <button
          type="button"
          key={option}
          aria-pressed={chosen === option}
          onClick={() => onChoose(option)}
          className={`cursor-pointer rounded-md border p-3 text-center text-sm transition-all hover:bg-muted/50 ${
            chosen === option
              ? 'border-primary bg-primary/10 text-primary font-medium'
              : 'border-input'
          }`}
        >
          {label(option)}
        </button>
      ))}
    </div>
  );
}
