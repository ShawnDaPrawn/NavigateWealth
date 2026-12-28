// @vitest-environment node
/**
 * Every field and every button on a screen has a name.
 *
 * WHY THIS EXISTS. A screen reader reads a field out by its label and a button
 * by its words. In December 2026 some 640 labels stood beside their field
 * without being tied to it, so the field was read out as "edit text", and 155
 * buttons (delete, close, copy, send) showed only an icon and were read out as
 * "button". Nothing looks wrong on such a screen, and no other test fails.
 *
 * WHEN THIS FAILS, it names the file, the line and the element:
 *  - a field: put a `<Label>` from `src/components/ui/label.tsx` before it, or
 *    give the field an `aria-label`;
 *  - a button with only an icon: give it an `aria-label` that says what it does
 *    and to what ("Delete Terms.pdf", not "Delete" on every row);
 *  - a label: its `htmlFor` names an id that nothing on the page has. Put the
 *    id on the field, or take the `htmlFor` away.
 */
import { describe, expect, it } from 'vitest';
import { labelsWithoutField, namelessParts } from '../test/nameless-parts';
import { everywhere, screens } from '../test/screen-source';

describe('what a screen reader meets', () => {
  it('has a name for every field and every button', () => {
    expect(screens.length).toBeGreaterThan(1000);
    expect(everywhere(namelessParts)).toEqual([]);
  }, 60_000);

  it('has a field for every label', () => {
    expect(everywhere(labelsWithoutField)).toEqual([]);
  }, 60_000);
});

describe('reading the names from the source', () => {
  const read = (jsx: string) =>
    namelessParts(`import { X } from 'lucide-react';\nconst Screen = () => (${jsx});`);

  it.each([
    ['an icon', '<button onClick={close}><X /></button>'],
    ['an icon or a spinner', '<Button>{busy ? <Spinner /> : <X />}</Button>'],
    ['a symbol', '<button>✕</button>'],
    ['nothing at all', '<button onClick={go} />'],
    ['an empty name', '<button aria-label=""><X /></button>'],
  ])('misses the name of a button that shows only %s', (_, jsx) => {
    expect(read(jsx)).toHaveLength(1);
  });

  it.each([
    ['its words', '<button><X /> Close</button>'],
    ['its label', '<button aria-label="Close"><X /></button>'],
    ['its title', '<button title="Close"><X /></button>'],
    ['the name on its icon', '<button><X aria-label="Close" /></button>'],
    ['a value', '<button><X />{name}</button>'],
    ['a part that may write something', '<button><StatusBadge status={status} /></button>'],
  ])('takes a button by %s', (_, jsx) => {
    expect(read(jsx)).toEqual([]);
  });

  it.each([
    ['no label', '<div><p>Surname</p><Input /></div>'],
    ['two labels before it', '<div><div><Label>A</Label><Label>B</Label></div><Input /></div>'],
    ['one label for a whole list', '<div><Label>Files</Label>{rows.map(() => <Input />)}</div>'],
    ['a label that names the field before it', '<><Label>A</Label><Input id={a.b} /><Input /></>'],
    ['a tick box with loose words', '<div><Checkbox /><span>Agree</span></div>'],
    [
      'only words before the choices',
      '<div><p>Sex</p><div role="group"><button>F</button></div></div>',
    ],
    ['a label beside a progress bar', '<div><Label>Sent</Label><div role="progressbar" /></div>'],
  ])('misses the name of a field with %s', (_, jsx) => {
    expect(read(jsx)).toHaveLength(1);
  });

  it.each([
    ['tied by its id', '<div><p><Label htmlFor="a">Surname</Label></p><Input id="a" /></div>'],
    ['inside a label', '<label>Surname <input /></label>'],
    ['behind the label', '<div><Label>Surname</Label><div><Icon /><Input /></div></div>'],
    ['before its label, when it is ticked', '<div><Checkbox /><Label>Agree</Label></div>'],
    ['in either of two ways', '<div><Label>A</Label>{long ? <Textarea /> : <Input />}</div>'],
    ['in a dialog', '<Dialog><DialogContent><Label>A</Label><Input /></DialogContent></Dialog>'],
    ['drawn on the spot', '<>{(() => { return <p><Label>A</Label><Input /></p>; })()}</>'],
    [
      'that is a row of choices',
      '<div><Label>Sex</Label><div role="group"><button>F</button></div></div>',
    ],
    ['with only a placeholder', '<Input placeholder="Search" />'],
    ['hidden from everybody', '<input type="file" aria-hidden="true" />'],
    ['that is not drawn', '<input type="file" className="hidden" />'],
    ['handed its id by the screen', '<Input id={id} />'],
    ['in a part that draws the label', '<Field label="Name"><p><Input /></p></Field>'],
  ])('takes a field %s', (_, jsx) => {
    expect(read(jsx)).toEqual([]);
  });

  it('leaves a field to the function that asked for it, unless a label is drawn with it', () => {
    const renderField = 'const renderField = () => { return <div><Input /></div>; };';
    expect(namelessParts(renderField)).toEqual([]);
    expect(namelessParts(renderField.replace('renderField', 'AmountField'))).toHaveLength(1);
    const label = '<div><Label htmlFor={field.id}>Amount</Label>';
    expect(namelessParts(renderField.replace('<div>', label))).toHaveLength(1);
  });

  it('finds a label for an id that is not there', () => {
    expect(labelsWithoutField('<Label htmlFor="surname">Surname</Label>')).toEqual(['1 surname']);
    expect(labelsWithoutField('<><Label htmlFor="a">A</Label><Input id="a" /></>')).toEqual([]);
    expect(
      labelsWithoutField('<><Label htmlFor="who-name">A</Label><Input id={`who-${key}`} /></>'),
    ).toEqual([]);
  });
});
