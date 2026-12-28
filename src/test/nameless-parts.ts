/**
 * The fields and buttons of a screen that would reach a screen reader without a
 * name, read from the screen's source.
 *
 * A field has a name when something on it says so (`aria-label`), when a label
 * holds it or carries its id, or when a shared `<Label>` stands beside it. The
 * last is read with the rules that the label itself goes by on the page
 * (`src/components/ui/fieldBeside.ts`): one label names one field. A placeholder
 * is a poor name, but it is one, so it passes.
 *
 * What one file cannot tell is left out: a field that is handed its id or other
 * properties, and one that a small function returns for a label elsewhere.
 */
import ts from 'typescript';
import {
  type Attributes,
  attributesOf,
  lineOf,
  parse,
  says,
  tagName,
  tagOf,
  visit,
} from './screen-source';

const FIELD =
  /^(input|textarea|select|Input|Textarea|SelectTrigger|Switch|Checkbox|Slider|RadioGroup|\w+InputField)$/;
const BUTTON = /^(button|Button|DsButton|(Dialog|Popover|Collapsible|DropdownMenu|Sheet)Trigger)$/;
const LABEL = /^(Field|Form)?Label$/;
const HOLDS_ITS_FIELD = /^(label|Label|FormControl|FormItem)$/;
const NAMES = ['aria-label', 'aria-labelledby', 'title', 'label', 'alt', 'placeholder'];
/** Nobody meets these, or what they are handed may name them. */
const EXCUSED = ['aria-hidden', 'asChild', '...'];

/** These draw nothing themselves, only what is in them. */
const CLEAR =
  /^(Select|Popover|Dialog|AlertDialog|Sheet|Tooltip|TooltipProvider|DropdownMenu|(React\.)?Fragment)$/;
/** What is in these is drawn over the page, away from what stands beside them in the source. */
const ELSEWHERE = /^(Select|Popover|Dialog|AlertDialog|Sheet|Tooltip|DropdownMenu)Content$/;

const isNamed = (attributes: Attributes) =>
  NAMES.some((name) => (attributes.get(name) ?? '""') !== '""');

const isUnseen = (attributes: Attributes) =>
  attributes.has('aria-hidden') ||
  says(attributes, 'type', /hidden/) ||
  says(attributes, 'className', /["'\s]hidden["'\s]/);

/** One element on the page, with what is in it. */
interface Element {
  is: 'element';
  node?: ts.Node;
  name: string;
  attributes: Attributes;
  inside: Drawn[];
}
type Drawn =
  | Element
  /** `a ? b : c` and `a && b`: one of these is drawn. */
  | { is: 'choice'; options: Drawn[][] }
  /** `rows.map(...)`: this is drawn any number of times. */
  | { is: 'list'; inside: Drawn[] }
  | { is: 'elsewhere'; inside: Drawn[] };

/** What a function returns, when it returns JSX. */
function drawnBy(drawing: ts.Expression): Drawn[] {
  if (ts.isParenthesizedExpression(drawing)) return drawnBy(drawing.expression);
  if (!ts.isArrowFunction(drawing) && !ts.isFunctionExpression(drawing)) return [];
  if (!ts.isBlock(drawing.body)) return draw(drawing.body);
  const options: Drawn[][] = [];
  (function returned(node: ts.Node) {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) options.push(draw(node.expression));
    ts.forEachChild(node, returned);
  })(drawing.body);
  return [{ is: 'choice', options }];
}

function draw(node: ts.Node): Drawn[] {
  if (ts.isJsxExpression(node)) return node.expression ? draw(node.expression) : [];
  if (ts.isParenthesizedExpression(node)) return draw(node.expression);
  if (ts.isJsxFragment(node)) return node.children.flatMap(draw);
  if (ts.isConditionalExpression(node))
    return [{ is: 'choice', options: [draw(node.whenTrue), draw(node.whenFalse)] }];
  if (ts.isBinaryExpression(node))
    return [{ is: 'choice', options: [draw(node.left), draw(node.right)] }];
  if (ts.isCallExpression(node)) {
    const calledHere = drawnBy(node.expression);
    return calledHere.length > 0
      ? calledHere
      : node.arguments.map((made) => ({ is: 'list', inside: drawnBy(made) }));
  }
  const tag = tagOf(node);
  if (!tag) return [];
  const name = tagName(node);
  const attributes = attributesOf(tag);
  const inside = ts.isJsxElement(node) ? node.children.flatMap(draw) : [];
  if (ELSEWHERE.test(name)) return [{ is: 'elsewhere', inside }];
  if (CLEAR.test(name) || attributes.has('asChild')) return inside;
  // A part of our own that is given a label draws it before what it holds.
  if (attributes.has('label') && inside.length > 0)
    inside.unshift({ is: 'element', name: 'Label', attributes: new Map(), inside: [] });
  return [{ is: 'element', node, name, attributes, inside }];
}

const isGroup = ({ name, attributes }: Pick<Element, 'name' | 'attributes'>) =>
  name === 'RadioGroup' || says(attributes, 'role', /["'](radio)?group["']/);
/** A bar that shows how far something is. No label names it, only what stands on it. */
const isBar = (attributes: Attributes) => says(attributes, 'role', /["'](progressbar|meter)["']/);
const isField = (part: Element) =>
  isGroup(part) || (FIELD.test(part.name) && !says(part.attributes, 'type', /button|submit/));
const isTicked = ({ name, attributes }: Element) =>
  /^(Checkbox|Switch)$/.test(name) ||
  (name === 'input' && says(attributes, 'type', /checkbox|radio/));
const isLabel = ({ name }: Element) => name === 'label' || LABEL.test(name);

/** The parts of a row that `test` is after: which, and how many at a time at the most. */
function find(row: Drawn[], test: (part: Element) => boolean) {
  const found: Element[] = [];
  let most = 0;
  for (const part of row) {
    if (part.is === 'element' && test(part)) {
      found.push(part);
      most += 1;
    } else if (part.is === 'choice') {
      const options = part.options.map((option) => find(option, test));
      found.push(...options.flatMap((option) => option.found));
      most += Math.max(0, ...options.map((option) => option.most));
    } else if (part.is === 'list' || (part.is === 'element' && !isGroup(part))) {
      const deeper = find(part.inside, test);
      found.push(...deeper.found);
      most += part.is === 'list' ? deeper.most * 2 : deeper.most;
    }
  }
  return { found, most };
}

/** Where a row stands: in `parent`, which is at `place` in the row above. */
interface Above {
  parent: Element;
  row: Drawn[];
  place: number;
}

/** The field that the label at `place` names, once for each way in which it may be drawn. */
function fieldBeside(row: Drawn[], place: number, above?: Above): Element[] {
  const before = row[place - 1];
  if (before) {
    const box = before.is === 'choice' ? before.options.flat() : [before];
    if (box.length > 0 && box.every((part) => part.is === 'element' && isTicked(part)))
      return box as Element[];
  }
  /** `undefined` when nothing after `from` is a field or a label. */
  const after = (parts: Drawn[], from: number): Element[] | undefined => {
    for (const part of parts.slice(from + 1)) {
      if (find([part], isLabel).most > 0) return [];
      const { found, most } = find([part], (one) => isField(one) && !isUnseen(one.attributes));
      if (most > 0) return most === 1 ? found : [];
    }
    return undefined;
  };
  const here = after(row, place);
  if (here || !above || find(above.parent.inside, isLabel).most !== 1) return here ?? [];
  return after(above.row, above.place) ?? [];
}

/** Every field in a drawing that a shared `<Label>` names because it stands beside it. */
function namedBeside(drawing: Drawn[]): Set<ts.Node | undefined> {
  const named = new Set<ts.Node | undefined>();
  (function go(row: Drawn[], from: number, to: number, above?: Above) {
    for (let place = from; place < to; place += 1) {
      const part = row[place];
      if (part.is === 'choice') {
        for (const option of part.options) {
          const drawn = [...row.slice(0, place), ...option, ...row.slice(place + 1)];
          go(drawn, place, place + option.length, above);
        }
        continue;
      }
      if (part.is !== 'element') {
        go(part.inside, 0, part.inside.length);
        continue;
      }
      const isLoose = LABEL.test(part.name) && !part.attributes.has('htmlFor');
      if (isLoose && find(part.inside, isField).most === 0)
        for (const field of fieldBeside(row, place, above)) named.add(field.node);
      go(part.inside, 0, part.inside.length, { parent: part, row, place });
    }
  })(drawing, 0, drawing.length);
  return named;
}

/** The whole piece of JSX that a field is part of, up to the function that draws it. */
function drawingOf(field: ts.Node): ts.Node {
  let outermost = field;
  for (let at = field.parent; at && !ts.isJsxAttribute(at); at = at.parent) {
    if (ts.isJsxElement(at) || ts.isJsxFragment(at)) outermost = at;
    else if (ts.isFunctionLike(at) && !ts.isCallExpression(called(at))) break;
  }
  return outermost;
}

/** What a function is handed to or called by, past its brackets. */
function called(drawing: ts.Node): ts.Node {
  return ts.isParenthesizedExpression(drawing.parent) ? called(drawing.parent) : drawing.parent;
}

/** Whether a small function draws this for its caller, who has the label: `renderField(field)`. */
function isForACaller(drawing: ts.Node): boolean {
  if (find(draw(drawing), ({ name }) => LABEL.test(name)).most > 0) return false;
  for (let at = drawing.parent; at; at = at.parent) {
    if (!ts.isFunctionLike(at)) continue;
    const named = ts.isVariableDeclaration(at.parent) ? at.parent : at;
    return /^[a-z]/.test((named as ts.NamedDeclaration).name?.getText() ?? '');
  }
  return false;
}

function isInALabel(field: ts.Node): boolean {
  for (let at = field.parent; at; at = at.parent) {
    if (HOLDS_ITS_FIELD.test(tagName(at))) return true;
  }
  return false;
}

/** Whether a part of a button is read out: words, a value, or a part that writes something. */
function speaks(node: ts.Node, icons: ReadonlySet<string>): boolean {
  const some = (...parts: ts.Node[]) => parts.some((part) => speaks(part, icons));
  if (ts.isJsxText(node) || ts.isStringLiteral(node)) return /[\p{L}\p{N}]/u.test(node.text);
  if (ts.isJsxExpression(node)) return !!node.expression && some(node.expression);
  if (ts.isParenthesizedExpression(node)) return some(node.expression);
  if (ts.isConditionalExpression(node)) return some(node.whenTrue, node.whenFalse);
  if (ts.isBinaryExpression(node)) {
    const isCondition = node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
    return isCondition ? some(node.right) : some(node.left, node.right);
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) return false;
  if (ts.isJsxFragment(node)) return some(...node.children);
  const tag = tagOf(node);
  if (!tag || isNamed(attributesOf(tag))) return true;
  if (ts.isJsxElement(node) && some(...node.children)) return true;
  const name = tagName(node);
  return !/^[a-z]|(Icon|Spinner|Loader)$/.test(name) && !icons.has(name);
}

/** Every field and button of a screen that has no name, as `line <Tag>`. */
export function namelessParts(source: string): string[] {
  const screen = parse(source);
  const icons = new Set<string>();
  const labelledIds = new Set<string | undefined>();
  visit(screen, (node) => {
    if (ts.isImportDeclaration(node) && node.moduleSpecifier.getText().includes('lucide-react')) {
      visit(node, (part) => {
        if (ts.isImportSpecifier(part)) icons.add(part.name.text);
      });
    }
    const tag = tagOf(node);
    if (tag) labelledIds.add(attributesOf(tag).get('htmlFor'));
  });

  const drawings = new Map<ts.Node, Set<ts.Node | undefined>>();
  const isBesideALabel = (field: ts.Node) => {
    const drawing = drawingOf(field);
    if (drawing === field || isForACaller(drawing)) return true;
    const named = drawings.get(drawing) ?? namedBeside(draw(drawing));
    drawings.set(drawing, named);
    return named.has(field);
  };

  const nameless: string[] = [];
  visit(screen, (node) => {
    const tag = tagOf(node);
    const name = tagName(node);
    if (!tag) return;
    const attributes = attributesOf(tag);
    const isChoice = isGroup({ name, attributes });
    if (!isChoice && !isBar(attributes) && !FIELD.test(name) && !BUTTON.test(name)) return;
    if (isNamed(attributes) || isUnseen(attributes)) return;
    if (EXCUSED.some((excuse) => attributes.has(excuse))) return;
    const id = attributes.get('id');
    const hasName = BUTTON.test(name)
      ? ts.isJsxElement(node) && node.children.some((child) => speaks(child, icons))
      : !isBar(attributes) &&
        ((id !== undefined && (labelledIds.has(id) || /^\{\w+\}$/.test(id))) ||
          isInALabel(node) ||
          isBesideALabel(node));
    if (!hasName) nameless.push(`${lineOf(node)} <${name}>`);
  });
  return nameless;
}

/** Every label for a fixed id that nothing in the same file can carry, as `line id`. */
export function labelsWithoutField(source: string): string[] {
  const labels: ts.StringLiteral[] = [];
  const texts = new Set<string>();
  const beginnings: string[] = [];
  visit(parse(source), (node) => {
    if (ts.isTemplateHead(node) && node.text) beginnings.push(node.text);
    if (!ts.isStringLiteralLike(node)) return;
    const { parent } = node;
    const isFor = ts.isJsxAttribute(parent) && parent.name.getText() === 'htmlFor';
    if (isFor && ts.isStringLiteral(node)) labels.push(node);
    else texts.add(node.text);
  });
  return labels
    .filter(({ text }) => !texts.has(text) && !beginnings.some((start) => text.startsWith(start)))
    .map((label) => `${lineOf(label)} ${label.text}`);
}
