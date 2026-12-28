/**
 * The field that a label stands beside.
 *
 * `<Label>Surname</Label><Input />` looks right, but nothing ties the two
 * together: a screen reader reads the field out as "edit text", without a
 * name. `Label` uses this to find the field and to give it the label's text.
 */

/** A row of answers. What is in it belongs to it, not to the label above. */
const GROUP = '[role=group], [role=radiogroup]';

const FIELD = [
  'input:not([type=hidden], [type=button], [type=submit], [type=reset])',
  'textarea',
  'select',
  '[role=combobox]',
  '[role=checkbox]',
  '[role=switch]',
  '[role=slider]',
  '[contenteditable=true]',
  GROUP,
].join(', ');

/** Hidden from everybody: a file input behind a button, the twin that Radix adds for forms. */
const HIDDEN = '[aria-hidden=true], [hidden], .hidden';

/** Its words stand after the box, not before it. */
const TICKED = '[role=checkbox], [role=switch], [type=checkbox], [type=radio], [role=radio]';

/** `element` itself or what it holds, leaving out the contents of groups in it. */
function within(element: Element, selector: string): Element[] {
  if (element.matches(selector)) return [element];
  if (element.matches(GROUP)) return [];
  return Array.from(element.querySelectorAll(selector)).filter((found) => {
    const group = found.parentElement?.closest(GROUP);
    return !group || !element.contains(group);
  });
}

/**
 * The one field that belongs to this label, or null when there is none or when
 * it is not clear which of several it is.
 */
export function fieldBeside(label: Element): Element | null {
  const before = label.previousElementSibling;
  if (before?.matches(TICKED) && !before.matches(HIDDEN)) return before;

  // Beside the label, else beside the row that holds the label and nothing else to fill in.
  for (const start of [label, label.parentElement]) {
    if (!start || (start !== label && within(start, 'label').length !== 1)) return null;
    for (let next = start.nextElementSibling; next; next = next.nextElementSibling) {
      // What follows the next label belongs to that one.
      if (within(next, 'label').length > 0) return null;
      const fields = within(next, FIELD).filter((field) => !field.matches(HIDDEN));
      if (fields.length > 0) return fields.length === 1 ? fields[0] : null;
    }
  }
  return null;
}

/** Whether something already gives the field its name. */
export function hasOwnName(field: Element): boolean {
  if (field.hasAttribute('aria-label') || field.hasAttribute('aria-labelledby')) return true;
  return ((field as HTMLInputElement).labels?.length ?? 0) > 0;
}
