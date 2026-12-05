/**
 * Turning an uploaded Markdown file into a knowledge entry.
 *
 * The practice writes its own material (house views, planning guides, process
 * notes) as Markdown. A file becomes one entry: its title is its first
 * heading, its text is kept exactly as written, because the headings and
 * lists are what let Vasco quote the right passage.
 */

import { scopeOfLibrary, type VascoLibrary } from '../../../../shared/vasco-libraries';
import { KB_MAX_CONTENT_CHARS } from './constants';
import { splitIntoParts } from './extractDocumentText';
import type { CreateKBEntryInput, KBEntryStatus } from './types';

export interface MarkdownDocument {
  fileName: string;
  title: string;
  content: string;
}

/** "tfsa_annual-limits.md" reads as "Tfsa annual limits" when a file has no heading. */
function titleFromFileName(fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!stem) return 'Untitled';
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/** Split a leading YAML front-matter block from the text. It is metadata, not material. */
function splitFrontMatter(text: string): { meta: string; body: string } {
  if (!text.startsWith('---\n')) return { meta: '', body: text };
  const end = text.indexOf('\n---', 3);
  if (end === -1) return { meta: '', body: text };
  const after = text.indexOf('\n', end + 4);
  return { meta: text.slice(4, end), body: after === -1 ? '' : text.slice(after + 1) };
}

/**
 * Read a Markdown (or plain text) file's text into a document. The title is
 * the front matter's `title`, else the first `# heading`, else the file's name.
 */
export function parseMarkdownDocument(fileName: string, raw: string): MarkdownDocument {
  const { meta, body } = splitFrontMatter(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  const content = body.trim();
  const declared = /^title:\s*["']?(.+?)["']?\s*$/m.exec(meta)?.[1];
  const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(content)?.[1];
  const title = (declared ?? heading ?? titleFromFileName(fileName)).trim().slice(0, 200);
  return { fileName, title, content };
}

/**
 * The entries one document is saved as. A document longer than an ordinary
 * entry holds is stored in the long format, and one longer than that as
 * numbered parts, so nothing is cut off.
 */
export function entriesForDocument(
  document: MarkdownDocument,
  library: VascoLibrary,
  status: KBEntryStatus,
): CreateKBEntryInput[] {
  const long = document.content.length > KB_MAX_CONTENT_CHARS;
  const parts = long ? splitIntoParts(document.content) : [document.content];
  return parts.map((content, index) => ({
    title:
      parts.length > 1
        ? `${document.title} (part ${index + 1} of ${parts.length})`
        : document.title,
    type: long ? 'reference' : 'article',
    content,
    category: 'General',
    tags: [],
    agentScope: scopeOfLibrary(library),
    priority: 5,
    status,
    sourceFileName: document.fileName,
  }));
}
