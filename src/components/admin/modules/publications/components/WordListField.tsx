/**
 * WordListField: a list that is filled one entry at a time. Type and press
 * Enter or the plus; the cross takes an entry away again.
 */
import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Badge } from '../../../../ui/badge';
import { Button } from '../../../../ui/button';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';

interface WordListFieldProps {
  label: string;
  /** What the plus does, such as "Add specialty". */
  addLabel: string;
  words: string[];
  onChange: (words: string[]) => void;
  /** Long entries stand under one another, short ones beside each other. */
  look: 'lines' | 'chips';
}

export function WordListField({ label, addLabel, words, onChange, look }: WordListFieldProps) {
  const [typed, setTyped] = useState('');
  const word = typed.trim();

  const add = () => {
    if (!word || words.includes(word)) return;
    onChange([...words, word]);
    setTyped('');
  };

  const cross = (entry: string) => (
    <button
      type="button"
      aria-label={`Remove ${entry}`}
      onClick={() => onChange(words.filter((other) => other !== entry))}
      className={look === 'chips' ? 'ml-1 hover:text-red-500' : 'text-gray-400 hover:text-red-500'}
    >
      <X className="h-3 w-3" aria-hidden="true" />
    </button>
  );

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            add();
          }}
          placeholder="Type and press Enter"
          className="flex-1"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={addLabel}
          onClick={add}
          disabled={!word}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      {words.length > 0 && look === 'chips' && (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {words.map((entry) => (
            <Badge
              key={entry}
              variant="secondary"
              className="text-xs bg-purple-50 text-purple-600 pr-1"
            >
              {entry}
              {cross(entry)}
            </Badge>
          ))}
        </div>
      )}
      {words.length > 0 && look === 'lines' && (
        <ul className="space-y-1 mt-1">
          {words.map((entry) => (
            <li
              key={entry}
              className="flex items-center gap-2 text-xs bg-gray-50 rounded px-2 py-1.5"
            >
              <span className="flex-1">{entry}</span>
              {cross(entry)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
