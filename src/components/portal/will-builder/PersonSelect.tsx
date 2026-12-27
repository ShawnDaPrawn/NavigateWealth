/**
 * Choosing one of the people the will names, or adding someone new on the
 * spot, so a person never has to leave a step to go and list somebody first.
 */
import { useId, useState } from 'react';
import { UserPlus } from 'lucide-react';

import {
  emptyPerson,
  nextId,
  type WillWorking,
  type WorkingPerson,
} from '../../../shared/wills/questionnaire/working';
import { Button } from '../../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { Question } from './fields';
import { personName, relationshipLabel } from './labels';
import { PersonDialog } from './PersonDialog';

/** The select's value for "nobody", which the kit does not allow to be empty. */
const NOBODY = '__nobody__';

interface PersonSelectProps {
  label: string;
  hint?: string;
  message?: string;
  working: WillWorking;
  update: (change: (working: WillWorking) => WillWorking) => void;
  value: string;
  onChange: (personId: string) => void;
  /** Who may be chosen. Everyone, when left out. */
  allow?: (person: WorkingPerson) => boolean;
  /** People already chosen elsewhere in the same question. */
  exclude?: readonly string[];
  /** The words for choosing nobody. Left out when someone must be chosen. */
  noneLabel?: string;
  /** What a new person starts as, such as a spouse. */
  newPerson?: Partial<WorkingPerson>;
  /** Whether an organisation may be added here too. */
  organisations?: boolean;
}

export function PersonSelect({
  label,
  hint,
  message,
  working,
  update,
  value,
  onChange,
  allow = () => true,
  exclude = [],
  noneLabel,
  newPerson,
  organisations = false,
}: PersonSelectProps) {
  const id = useId();
  const [adding, setAdding] = useState<WorkingPerson | null>(null);

  const choices = working.people.filter(
    (person) => person.id === value || (allow(person) && !exclude.includes(person.id)),
  );
  const start = (kind: WorkingPerson['kind']) =>
    setAdding({ ...emptyPerson(nextId('person', working.people)), ...newPerson, kind });

  return (
    <Question label={label} hint={hint} message={message} htmlFor={id}>
      {choices.length > 0 || noneLabel ? (
        <Select
          // Never undefined: the select would go on showing its last choice.
          value={value || (noneLabel ? NOBODY : '')}
          onValueChange={(chosen) => onChange(chosen === NOBODY ? '' : chosen)}
        >
          <SelectTrigger
            id={id}
            aria-invalid={message ? true : undefined}
            className="w-full text-[16px] data-[size=default]:h-[44px] sm:text-sm sm:data-[size=default]:h-10"
          >
            <SelectValue placeholder="Choose someone" />
          </SelectTrigger>
          <SelectContent>
            {noneLabel ? <SelectItem value={NOBODY}>{noneLabel}</SelectItem> : null}
            {choices.map((person) => (
              <SelectItem key={person.id} value={person.id}>
                {personName(person)}
                {relationshipLabel(person) ? ` (${relationshipLabel(person)})` : ''}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-sm text-gray-600">Nobody on your list can be chosen here yet.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-[44px] sm:h-10"
          onClick={() => start('person')}
        >
          <UserPlus aria-hidden="true" />
          Add someone new
        </Button>
        {organisations ? (
          <Button
            type="button"
            variant="outline"
            className="h-[44px] sm:h-10"
            onClick={() => start('organisation')}
          >
            Add an organisation
          </Button>
        ) : null}
      </div>

      <PersonDialog
        person={adding}
        isNew
        onClose={() => setAdding(null)}
        onSave={(person) => {
          update((current) => ({ ...current, people: [...current.people, person] }));
          if (allow(person)) onChange(person.id);
          setAdding(null);
        }}
      />
    </Question>
  );
}
