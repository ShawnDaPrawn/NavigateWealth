/**
 * The answers of an application that are a list ("Medical Aid", "Unit Trust"),
 * however they are on file: as a list, as ticks by name, or as one text. The
 * client import has them from a spreadsheet, where they are one cell: "Life
 * cover (A-1); Medical aid" or "Life cover, Medical aid".
 */
export function answerList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean);
  }

  if (typeof value === 'string') {
    const text = value.trim();
    if (text.startsWith('[') && text.endsWith(']')) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) return answerList(parsed);
      } catch {
        // Not a stored list after all: read it as it is written.
      }
    }
    return answerList(text.split(text.includes(';') ? ';' : ','));
  }

  if (value && typeof value === 'object') {
    return answerList(
      Object.entries(value)
        .filter(([, ticked]) => Boolean(ticked))
        .map(([name]) => name),
    );
  }

  return [];
}
