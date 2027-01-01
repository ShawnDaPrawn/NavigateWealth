/** Text drawn on a canvas in the firm's typefaces: the email signature and social pictures. */

export const IMAGE_SANS =
  "'Inter Variable', Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
export const IMAGE_SERIF = "'Newsreader Variable', Newsreader, Georgia, 'Times New Roman', serif";

export interface TextStyle {
  font: string;
  /** Extra space between letters, in px. */
  tracking?: number;
  uppercase?: boolean;
}

export type MeasureText = (text: string, style: TextStyle) => number;

/** Greedy word wrap. A single word wider than the line is left whole. */
export function wrapText(
  text: string,
  maxWidth: number,
  style: TextStyle,
  measure: MeasureText,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate, style) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}
