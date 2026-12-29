// @vitest-environment node
/**
 * Whatever reacts to the mouse can be used with the keyboard too.
 *
 * WHY THIS EXISTS. In December 2026 some fifty cards, rows and drop zones were
 * a `<div onClick>`: the Tab key went past them, and Enter did nothing. "Delete"
 * in two lists was among them, and the times on the client's booking page.
 * Other buttons were invisible until a pointer was over their row, so on a
 * phone they never appeared at all. And some stood inside another button or an
 * entry of a menu, where no key and no screen reader finds them. With a mouse
 * all of it works, and no other test fails.
 *
 * WHEN THIS FAILS, it names the file, the line and the element:
 *  - a box without controls of its own: `{...pressable(onPress)}` from
 *    `src/utils/pressable.ts` in place of the `onClick`;
 *  - a box or a table row that holds buttons: keep its `onClick`, and make its
 *    name a `<button type="button">` without a handler. The press goes on to
 *    the box;
 *  - a control that shows only under the pointer: the class `ds-reveal` on it,
 *    inside a `group`;
 *  - a control inside another one: `<Button asChild><Link to=…>` for a link that
 *    looks like a button, and a row as above. In a menu, an entry of its own;
 *  - a file field that is `hidden` and opens by its label: `className="sr-only"`
 *    on the field, and `relative` on the label. The ring of the keyboard is then
 *    drawn around the label (`globals.css`);
 *  - a `<main>` without `id="main-content"`: "Skip to main content", the first
 *    stop of the Tab key on every page, leads there. A page inside one of the
 *    frames (`MainLayout`, `PortalShell`, `AdminLayout`) has its `<main>` already.
 */
import { describe, expect, it } from 'vitest';
import {
  controlsInControls,
  mouseOnlyFileFields,
  mouseOnlyParts,
  pointerOnlyControls,
} from '../test/mouse-only-parts';
import {
  attributesOf,
  everywhere,
  lineOf,
  parse,
  tagName,
  tagOf,
  visit,
} from '../test/screen-source';

const admin = 'src/components/admin/modules';
/** Boxes whose keyboard way is somewhere that their own source does not show. */
const ELSEWHERE = new Map([
  [`${admin}/applications/components/ApplicationsTable.tsx <TableRow>`, 'rowActions() opens it'],
  [`${admin}/resources/builder/FormCanvas.tsx <div>`, 'the outline beside it chooses the block'],
  [`${admin}/social-media/PostCalendar.tsx <div>`, "the day's head above it is a button"],
  [`${admin}/esign/components/PDFViewer.tsx <div>`, 'the list beside it chooses the field'],
]);

describe('what reacts to the mouse', () => {
  it('can be pressed with the keyboard too', () => {
    const found = everywhere(mouseOnlyParts);
    const place = (part: string) => part.replace(/:\d+/, '');
    expect(found.filter((part) => !ELSEWHERE.has(place(part)))).toEqual([]);
    // Take a place out of the list when it has a control of its own.
    expect([...new Set(found.map(place))].sort()).toEqual([...ELSEWHERE.keys()].sort());
  }, 60_000);

  it('takes a file without a mouse', () => {
    expect(everywhere(mouseOnlyFileFields)).toEqual([]);
  }, 60_000);

  it('can be seen without a mouse', () => {
    expect(everywhere(pointerOnlyControls)).toEqual([]);
  }, 60_000);

  it('does not stand inside another control', () => {
    expect(everywhere(controlsInControls)).toEqual([]);
  }, 60_000);

  it('is reached past the menus: "Skip to main content" has a place to go', () => {
    const mains = everywhere((source) => {
      const found: string[] = [];
      visit(parse(source), (node) => {
        const tag = tagOf(node);
        if (tag && tagName(node) === 'main' && attributesOf(tag).get('id') !== '"main-content"')
          found.push(`${lineOf(node)} <main>`);
      });
      return found;
    });
    // Documents that are printed, not pages.
    expect(mains.filter((part) => !/(PdfLayout|PdfView)\.tsx:/.test(part))).toEqual([]);
  }, 60_000);
});

describe('reading it from the source', () => {
  const read = (jsx: string) => mouseOnlyParts(`const Screen = () => (${jsx});`);

  it.each([
    ['a box', '<div onClick={open}>Terms</div>'],
    ['a card', '<Card onClick={() => open(row)}><h3>Terms</h3></Card>'],
    [
      'a row with only another button',
      '<tr onClick={open}><td><button onClick={drop} /></td></tr>',
    ],
    ['a box that no Tab key reaches', '<div onClick={open} onKeyDown={open}>Terms</div>'],
  ])('finds %s', (_, jsx) => {
    expect(read(jsx)).toHaveLength(1);
  });

  it.each([
    ['a button', '<button onClick={open}>Terms</button>'],
    ['a box made pressable', '<div {...pressable(open)}>Terms</div>'],
    ['a box with its keys', '<div tabIndex={0} onClick={open} onKeyDown={onKey}>Terms</div>'],
    ['a row whose name is a button', '<tr onClick={open}><td><button>Terms</button></td></tr>'],
    [
      'a row with a button for it',
      '<tr onClick={() => open(a)}><Button onClick={() => open(a)} /></tr>',
    ],
    ['a box around its own choice', '<div onClick={pick}><RadioGroupItem value="1" /></div>'],
    ['a box that only stops a press', '<td onClick={(e) => e.stopPropagation()}>Terms</td>'],
    ['the ground behind a menu', '<div aria-hidden="true" onClick={close} />'],
  ])('lets %s pass', (_, jsx) => {
    expect(read(jsx)).toEqual([]);
  });

  const shown = (className: string) =>
    pointerOnlyControls(`const Row = () => <div className="${className}"><Button /></div>;`);

  it('finds a control that only a pointer brings up', () => {
    expect(shown('opacity-0 group-hover:opacity-100')).toEqual([
      '1 <div> never appears for the keyboard or a touch screen',
    ]);
    expect(shown('opacity-0 group-hover:opacity-100 focus-within:opacity-100')).toEqual([
      '1 <div> never appears for a touch screen',
    ]);
    expect(shown('[@media(hover:hover)]:opacity-0 group-hover:opacity-100')).toEqual([
      '1 <div> never appears for the keyboard',
    ]);
    expect(shown('ds-reveal')).toEqual([]);
    expect(pointerOnlyControls('<i className="opacity-0 group-hover:opacity-100" />')).toEqual([]);
  });

  it.each([
    ['a link around a button', '<Link to="/a"><Button>Terms</Button></Link>', 1],
    ['a row that is a button', '<div role="button"><button>Delete</button></div>', 1],
    ['a pressable box', '<div {...pressable(open)}><a href="/a">Terms</a></div>', 1],
    ['an entry of a menu', '<DropdownMenuItem><button>Delete</button></DropdownMenuItem>', 1],
    ['a button that lends its looks', '<Button asChild><Link to="/a">Terms</Link></Button>', 0],
    ['a button with an icon called Link', '<Button><Link className="h-4" /> Terms</Button>', 0],
    [
      'a box around a hidden file field',
      '<div role="button"><input className="hidden" /></div>',
      0,
    ],
    ['a group of choices', '<div role="radiogroup"><button role="radio">A</button></div>', 0],
  ])('counts the controls inside %s', (_, jsx, count) => {
    expect(controlsInControls(`const Screen = () => (${jsx});`)).toHaveLength(count);
  });

  it.each([
    ['not drawn, in its label', '<label>Add <input type="file" className="hidden" /></label>', 1],
    [
      'not drawn, beside its label',
      '<><Label htmlFor="copy">Add</Label><input id="copy" type="file" className="hidden" /></>',
      1,
    ],
    ['drawn too small to see', '<label><input type="file" className="sr-only" /></label>', 0],
    ['opened by a button', '<><Button /><input ref={file} type="file" className="hidden" /></>', 0],
    [
      'opened by a button through its id',
      `<><Label htmlFor={id}>Proof</Label><Button onClick={() => document.getElementById(id)?.click()} />
        <input id={id} type="file" className="hidden" /></>`,
      0,
    ],
  ])('looks at a file field that is %s', (_, jsx, count) => {
    expect(mouseOnlyFileFields(`const Screen = () => (${jsx});`)).toHaveLength(count);
  });
});
