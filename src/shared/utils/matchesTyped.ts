/**
 * Does somebody match what was typed into a search box? Every word has to stand
 * in one of their details, in any order: "Bongani Nkosi", "nkosi bon" and a name
 * pasted with a space behind it all find Bongani Nkosi. An empty box matches
 * everybody.
 */
export function matchesTyped(
  typed: string,
  details: readonly (string | null | undefined)[],
): boolean {
  const text = details.join('\n').toLowerCase();
  return typed
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
