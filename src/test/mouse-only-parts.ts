/**
 * What on a screen only a mouse can use, read from the screen's source.
 *
 * A `<div onClick>` cannot be reached with the Tab key, and Enter does nothing
 * on it. It is fine when something in it is a control that does the same: a
 * `<button>` without a handler of its own, whose press goes on to the box, or a
 * control whose handler calls what the box calls.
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

/** Elements that draw a plain box, whatever they are called. */
const BOX = /^(Card(Header|Content|Title|Footer)?|Table(Row|Cell|Head)|Badge|DsPill|ScrollRow)$/;
const CONTROL =
  /^(a|button|input|label|option|select|summary|textarea|Button|DsButton|Link|NavLink|Checkbox|Switch|RadioGroupItem|Input|Textarea|\w+Trigger|DropdownMenuItem)$/;
const HANDLERS = ['onClick', 'onSelect', 'onCheckedChange', 'onValueChange', 'onChange', 'to'];
const ONLY_STOPS =
  /^\{\s*\(?\w+\)?\s*=>\s*\{?\s*\w+\.(stopPropagation|preventDefault)\(\);?\s*\}?\s*\}$/;

/** `motion.div` draws a `div`. */
const drawnTag = (node: ts.Node) => tagName(node).replace(/^motion\./, '');
const isBox = (name: string) => (/^[a-z]/.test(name) ? !CONTROL.test(name) : BOX.test(name));

/** What a handler calls or hands on: `{() => onOpen(row.id)}` and `{onOpen}` are both `onOpen`. */
function calledBy(tag: ts.JsxOpeningLikeElement): Set<string> {
  const names = new Set<string>();
  for (const attribute of tag.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !HANDLERS.includes(attribute.name.getText())) continue;
    visit(attribute, (node) => {
      if (ts.isCallExpression(node)) names.add(node.expression.getText().replace('?', ''));
      if (ts.isJsxExpression(node) && node.expression && ts.isIdentifier(node.expression))
        names.add(node.expression.text);
    });
  }
  for (const name of names)
    if (/\.(stopPropagation|preventDefault|closest)$/.test(name)) names.delete(name);
  return names;
}

/** Whether something in the box can be reached with the keyboard and does what the box does. */
function holdsItsControl(box: ts.Node, tag: ts.JsxOpeningLikeElement): boolean {
  const wanted = calledBy(tag);
  let found = false;
  visit(box, (node) => {
    const inner = tagOf(node);
    const name = drawnTag(node);
    if (!inner || node === box || !CONTROL.test(name)) return;
    const attributes = attributesOf(inner);
    // Its press goes on to the box; so does the press that ticks a choice.
    const passesOn = name === 'button' && !attributes.has('onClick');
    const isItsChoice = name === 'RadioGroupItem';
    if (passesOn || isItsChoice || [...calledBy(inner)].some((called) => wanted.has(called)))
      found = true;
  });
  return found;
}

/** Every box that reacts to a click and to no key, as `line <Tag>`. */
export function mouseOnlyParts(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    const tag = tagOf(node);
    const name = drawnTag(node);
    if (!tag || !isBox(name)) return;
    const attributes = attributesOf(tag);
    if (!attributes.has('onClick') || attributes.has('aria-hidden') || attributes.has('asChild'))
      return;
    if (ONLY_STOPS.test(attributes.get('onClick') ?? '')) return;
    if (attributes.has('onKeyDown') && attributes.has('tabIndex')) return;
    if (!holdsItsControl(node, tag)) found.push(`${lineOf(node)} <${name}>`);
  });
  return found;
}

const APPEARS_WITH_POINTER = /group-hover(\/\w+)?:opacity-100/;
const HIDDEN = /(^|[\s'"`])opacity-0(?=[\s'"`])/;
const HIDDEN_WHERE_A_POINTER_IS = /\[@media\(hover:hover\)\]:opacity-0/;
const APPEARS_WITH_FOCUS = /(focus-visible|focus-within|group-focus-within(\/\w+)?):opacity-100/;
const APPEARS_WITHOUT_POINTER = /\[@media\(hover:none\)\]:opacity-100/;

function holdsAControl(node: ts.Node): boolean {
  let found = false;
  visit(node, (inner) => {
    if (CONTROL.test(drawnTag(inner))) found = true;
  });
  return found;
}

/** Every control that is invisible until a pointer is over it, as `line <Tag> what is missing`. */
export function pointerOnlyControls(source: string): string[] {
  const found: string[] = [];
  const isInvisible = (attributes: Attributes) =>
    says(attributes, 'className', HIDDEN) ||
    says(attributes, 'className', HIDDEN_WHERE_A_POINTER_IS);
  visit(parse(source), (node) => {
    const tag = tagOf(node);
    if (!tag) return;
    const attributes = attributesOf(tag);
    if (!isInvisible(attributes) || !says(attributes, 'className', APPEARS_WITH_POINTER)) return;
    if (!holdsAControl(node)) return;
    const missing = [
      says(attributes, 'className', APPEARS_WITH_FOCUS) ? '' : 'the keyboard',
      says(attributes, 'className', HIDDEN) &&
      !says(attributes, 'className', APPEARS_WITHOUT_POINTER)
        ? 'a touch screen'
        : '',
    ].filter(Boolean);
    if (missing.length > 0)
      found.push(`${lineOf(node)} <${tagName(node)}> never appears for ${missing.join(' or ')}`);
  });
  return found;
}

const NOT_DRAWN = /(^|[\s'"`])hidden(?=[\s'"`])/;

/**
 * Every file field that is not drawn (`hidden`) and that only a press on its
 * label opens, as `line <input>`: a label takes no key. A button may open the
 * field too, by its ref or its id.
 */
export function mouseOnlyFileFields(source: string): string[] {
  const file = parse(source);
  const idIn = (written = '') => written.replace(/^\{|\}$/g, '');
  const labelled = new Set<string>();
  const opened = new Set<string>();
  visit(file, (node) => {
    const tag = tagOf(node);
    if (tag && attributesOf(tag).has('htmlFor'))
      labelled.add(idIn(attributesOf(tag).get('htmlFor')));
    if (ts.isCallExpression(node) && /\.getElementById$/.test(node.expression.getText()))
      opened.add(node.arguments[0]?.getText() ?? '');
  });

  const found = new Set<string>();
  const look = (within: ts.Node, isOpenedByLabel: (id: string) => boolean) =>
    visit(within, (node) => {
      const tag = tagOf(node);
      if (!tag) return;
      const attributes = attributesOf(tag);
      if (attributes.get('type') !== '"file"' || !says(attributes, 'className', NOT_DRAWN)) return;
      const id = idIn(attributes.get('id'));
      if (isOpenedByLabel(id) && !opened.has(id)) found.add(`${lineOf(node)} <${tagName(node)}>`);
    });
  visit(file, (node) => {
    if (/^label$/i.test(tagName(node))) look(node, () => true);
  });
  look(file, (id) => labelled.has(id));
  return [...found];
}

const CONTROL_ROLE = /^['"](button|link|checkbox|radio|option|tab|menuitem|switch)['"]$/;
const OUTER =
  /^(a|button|summary|Button|DsButton|Link|NavLink|\w+Trigger|DropdownMenuItem|CommandItem|SelectItem)$/;

/** Whether the element itself is something to press, tick or follow. `asChild` lends its looks only. */
function isControl(node: ts.Node, attributes: Attributes): boolean {
  if (attributes.has('asChild')) return false;
  return (
    OUTER.test(drawnTag(node)) ||
    CONTROL_ROLE.test(attributes.get('role') ?? '') ||
    /\bpressable\(/.test(attributes.get('...') ?? '')
  );
}

/** Every control that holds another one, as `line <Tag> holds <Tag>`: a screen reader says only the outer. */
export function controlsInControls(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    const tag = tagOf(node);
    if (!tag || !ts.isJsxElement(node) || !isControl(node, attributesOf(tag))) return;
    for (const child of node.children)
      visit(child, (inner) => {
        const innerTag = tagOf(inner);
        const name = drawnTag(inner);
        if (!innerTag || name === 'label' || !(CONTROL.test(name) || OUTER.test(name))) return;
        const attributes = attributesOf(innerTag);
        const isIcon = name === 'Link' && !attributes.has('to');
        const isOutOfReach =
          says(attributes, 'tabIndex', /-1/) ||
          attributes.has('aria-hidden') ||
          says(attributes, 'className', NOT_DRAWN);
        if (!isIcon && !isOutOfReach)
          found.push(
            `${lineOf(node)} <${drawnTag(node)}> holds <${name}> of line ${lineOf(inner)}`,
          );
      });
  });
  return found;
}
