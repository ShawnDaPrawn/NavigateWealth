/**
 * Works through `items` with at most `size` at once, in order. Once `go`
 * answers false no further item is started; those already started finish.
 * Answers what each started item gave, in the order of `items`.
 */
export async function pool<T, R>(
  items: readonly T[],
  size: number,
  work: (item: T) => Promise<R>,
  go: () => boolean = () => true,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length && go()) {
      const at = next;
      next += 1;
      results[at] = await work(items[at]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return results;
}
