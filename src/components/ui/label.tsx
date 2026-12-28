import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';

import { fieldBeside, hasOwnName } from './fieldBeside';
import { cn } from './utils';

/**
 * A visible label. With `htmlFor` it names the field that has that id. Without
 * it the label names the one field it stands beside, so a field cannot be left
 * nameless because the pair of ids was forgotten.
 */
function Label({
  className,
  id,
  htmlFor,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  const ownId = React.useId();
  const labelId = id ?? ownId;
  const label = React.useRef<HTMLLabelElement>(null);
  const named = React.useRef<Element | null>(null);

  // After every render, because the field can come and go with its parent.
  // `aria-labelledby` and not `for`: a click on the words does what it did.
  React.useEffect(() => {
    const wraps = label.current?.control;
    const field = htmlFor || wraps || !label.current ? null : fieldBeside(label.current);
    if (named.current && named.current !== field) unname(named.current, labelId);
    named.current = null;
    if (!field) return;
    if (!hasOwnName(field)) field.setAttribute('aria-labelledby', labelId);
    if (field.getAttribute('aria-labelledby') === labelId) named.current = field;
  });
  React.useEffect(
    () => () => {
      if (named.current) unname(named.current, labelId);
    },
    [labelId],
  );

  return (
    <LabelPrimitive.Root
      ref={label}
      id={id ?? (htmlFor ? undefined : ownId)}
      htmlFor={htmlFor}
      data-slot="label"
      className={cn(
        'flex items-center gap-2 text-sm leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

function unname(field: Element, labelId: string) {
  if (field.getAttribute('aria-labelledby') === labelId) field.removeAttribute('aria-labelledby');
}

export { Label };
