/** Reads a style sheet the way a printer meets it; jsdom lays nothing out and prints nothing. */

function* rulesOf(css: string): Generator<[prelude: string, body: string]> {
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{' && depth++ === 0) open = i;
    if (css[i] === '}' && --depth === 0) {
      yield [css.slice(start, open).trim(), css.slice(open + 1, i)];
      start = i + 1;
    }
  }
}

/** The declarations that win on paper for one selector (one class each, so order and !important decide). */
export function onPaper(css: string, selector: string): Record<string, string> {
  const won = new Map<string, string>();
  const read = (text: string) => {
    for (const [prelude, body] of rulesOf(text)) {
      if (prelude === '@media print') read(body);
      if (!prelude.split(',').some((part) => part.trim() === selector)) continue;
      for (const declaration of body.split(';')) {
        const at = declaration.indexOf(':');
        const [name, value] = [declaration.slice(0, at).trim(), declaration.slice(at + 1).trim()];
        const held = won.get(name)?.endsWith('!important') && !value.endsWith('!important');
        if (at > 0 && !held) won.set(name, value);
      }
    }
  };
  read(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  return Object.fromEntries(
    [...won].map(([name, value]) => [name, value.replace(/\s*!important$/, '')]),
  );
}
