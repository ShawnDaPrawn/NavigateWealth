/**
 * Choosing several of the people the will names, by ticking them, or adding
 * someone new on the spot.
 */
import { useId, useState } from 'react';
import { AlertCircle, UserPlus } from 'lucide-react';

import {
  emptyPerson,
  nextId,
  type WillWorking,
  type WorkingPerson,
} from '../../../shared/wills/questionnaire/working';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { personName, relationshipLabel } from './labels';
import { PersonDialog } from './PersonDialog';

interface PeoplePickerProps {
  label: string;
  hint?: string;
  message?: string;
  working: WillWorking;
  update: (change: (working: WillWorking) => WillWorking) => void;
  value: readonly string[];
  onChange: (personIds: string[]) => void;
  /** Who may be chosen. Everyone, when left out. */
  allow?: (person: WorkingPerson) => boolean;
  /** The most that may be chosen. */
  max?: number;
  /** Whether an organisation may be added here too. */
  organisations?: boolean;
}

export function PeoplePicker({
  label,
  hint,
  message,
  working,
  update,
  value,
  onChange,
  allow = () => true,
  max = Infinity,
  organisations = false,
}: PeoplePickerProps) {
  const id = useId();
  const [adding, setAdding] = useState<WorkingPerson | null>(null);
  const choices = working.people.filter((person) => value.includes(person.id) || allow(person));
  const full = value.length >= max;

  const toggle = (personId: string, chosen: boolean) =>
    onChange(chosen ? [...value, personId] : value.filter((other) => other !== personId));
  const start = (kind: WorkingPerson['kind']) =>
    setAdding({ ...emptyPerson(nextId('person', working.people)), kind });

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-gray-900">{label}</legend>
      {hint ? <p className="text-sm text-gray-600">{hint}</p> : null}
      {choices.length > 0 ? (
        <ul className="space-y-2">
          {choices.map((person) => {
            const chosen = value.includes(person.id);
            const boxId = `${id}-${person.id}`;
            return (
              <li key={person.id}>
                <label
                  htmlFor={boxId}
                  className={`flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 ${
                    chosen ? 'border-purple-600 bg-purple-50' : 'border-gray-200 bg-white'
                  }`}
                >
                  <Checkbox
                    id={boxId}
                    checked={chosen}
                    disabled={!chosen && full}
                    onCheckedChange={(checked) => toggle(person.id, checked === true)}
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block break-words font-medium text-gray-900">
                      {personName(person)}
                    </span>
                    {relationshipLabel(person) ? (
                      <span className="block text-gray-600">{relationshipLabel(person)}</span>
                    ) : null}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-gray-600">Nobody on your list can be chosen here yet.</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-[44px] sm:h-10"
          disabled={full}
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
            disabled={full}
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
          if (allow(person)) onChange([...value, person.id]);
          setAdding(null);
        }}
      />
      {message ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-red-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </p>
      ) : null}
    </fieldset>
  );
}
