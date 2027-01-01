/** The words set over a picture: headline, the line under it, place and logo. */
import { Checkbox } from '../../../../ui/checkbox';
import { Input } from '../../../../ui/input';
import { Label } from '../../../../ui/label';
import { DsSegmented } from '../../../layout/page';
import type { PictureWords } from './pictureLayout';

interface WordsFieldsProps {
  /** Keeps the ids apart when two of these are on a page. */
  id: string;
  words: PictureWords;
  onChange: (words: PictureWords) => void;
}

export function WordsFields({ id, words, onChange }: WordsFieldsProps) {
  const set = (patch: Partial<PictureWords>) => onChange({ ...words, ...patch });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-headline`}>Headline</Label>
        <Input
          id={`${id}-headline`}
          value={words.headline}
          onChange={(e) => set({ headline: e.target.value })}
          placeholder="Your savings deserve a second look"
          maxLength={80}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-support`}>Line under it</Label>
        <Input
          id={`${id}-support`}
          value={words.support}
          onChange={(e) => set({ support: e.target.value })}
          placeholder="Optional"
          maxLength={160}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <DsSegmented
          label="Where the words go"
          value={words.at}
          onChange={(at) => set({ at })}
          options={[
            { value: 'bottom', label: 'Bottom' },
            { value: 'top', label: 'Top' },
          ]}
        />
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-logo`}
            checked={words.logo}
            onCheckedChange={(checked) => set({ logo: checked === true })}
          />
          <Label htmlFor={`${id}-logo`} className="cursor-pointer">
            Logo
          </Label>
        </div>
      </div>
    </div>
  );
}
