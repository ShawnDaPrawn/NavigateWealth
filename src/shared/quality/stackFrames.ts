/**
 * Reading a stack trace: the text browsers and Deno put in `error.stack`,
 * turned into frames.
 *
 * A production stack names the minified bundle (`index-BBgzBe3P.js:1:48213`),
 * which says nothing to a person. The server turns those positions back into
 * source files with the build's source map (quality-issue-sourcemaps.ts); this
 * module is the part both sides share: parsing the text, and saying which
 * frame is the one to look at first.
 *
 * Pure. No I/O.
 */

/** One line of a stack, as the runtime printed it. */
export interface RawStackFrame {
  /** The function name the runtime gave. Minified in a production bundle. */
  function?: string;
  /** The script URL or file path. */
  file: string;
  /** 1-based, as printed. */
  line: number;
  /** 1-based, as printed. */
  column: number;
}

/** A frame as the Issues screen shows it. */
export interface StackFrame {
  function?: string;
  /** `src/components/…` when mapped; the script URL when not. */
  file: string;
  line: number;
  column?: number;
  /** In this repository's own code, not a dependency or a browser extension. */
  inApp: boolean;
  /** True when `file` and `line` are the original source, not the bundle. */
  mapped: boolean;
}

export const MAX_STACK_FRAMES = 30;

// "    at fn (https://host/assets/x.js:1:2345)" and "    at https://host/x.js:1:2345"
const V8_FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/;
// "fn@https://host/assets/x.js:1:2345" and "@https://host/x.js:1:2345"
const GECKO_FRAME = /^\s*(?:([^@]*)@)?(.+?):(\d+):(\d+)\s*$/;

function cleanFunctionName(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const cleaned = name
    .replace(/^async /, '')
    .replace(/^new /, '')
    .replace(/ \[as [^\]]+\]$/, '')
    .replace(/\/<$/, '')
    .trim();
  if (!cleaned || cleaned === '<anonymous>' || cleaned === 'anonymous') return undefined;
  return cleaned.slice(0, 120);
}

/**
 * Parse `error.stack`. Lines that are not frames (the message, "at async
 * Promise.all (index 0)", native code) are skipped.
 */
export function parseStackFrames(
  stack: string | undefined,
  max = MAX_STACK_FRAMES,
): RawStackFrame[] {
  if (!stack) return [];
  const frames: RawStackFrame[] = [];
  for (const text of stack.split('\n')) {
    if (frames.length >= max) break;
    if (text.length > 1000) continue;
    const isV8 = /^\s*at /.test(text);
    const match = isV8 ? V8_FRAME.exec(text) : GECKO_FRAME.exec(text);
    if (!match) continue;
    // "at async https://…": an awaited frame with no function name.
    const file = match[2].trim().replace(/^async /, '');
    // "eval at <anonymous> (…)" and friends name no file a person can open.
    if (!file || /\s/.test(file) || file.startsWith('<') || file === 'native') continue;
    const line = Number(match[3]);
    const column = Number(match[4]);
    if (!Number.isFinite(line) || !Number.isFinite(column) || line < 1) continue;
    frames.push({ function: cleanFunctionName(match[1]), file: file.slice(0, 500), line, column });
  }
  return frames;
}

/**
 * A source path from a source map, as a path in this repository:
 * `../../src/components/x.tsx` → `src/components/x.tsx`.
 */
export function normalizeSourcePath(source: string): string {
  const cleaned = source
    .replace(/^[a-z]+:\/\/\/?/i, '')
    .replace(/\\/g, '/')
    .replace(/[?#].*$/, '');
  const modules = cleaned.lastIndexOf('node_modules/');
  if (modules >= 0) return cleaned.slice(modules).slice(0, 300);
  const src = cleaned.search(/(^|\/)src\//);
  if (src >= 0) return cleaned.slice(cleaned.indexOf('src/', src)).slice(0, 300);
  return cleaned.replace(/^(\.\.?\/)+/, '').slice(0, 300);
}

/** Our own code: under `src/`, and not a dependency. */
export function isInAppSource(path: string): boolean {
  return path.startsWith('src/') && !path.includes('node_modules/');
}

/**
 * A server frame needs no source map: Deno prints the file it ran. Only the
 * path is tidied, so it reads the same as a browser frame.
 */
export function describeServerFrames(stack: string | undefined): StackFrame[] {
  return parseStackFrames(stack).map((frame) => {
    const marker = frame.file.indexOf('/src/supabase/functions/');
    const inRepo = marker >= 0;
    const file = inRepo
      ? frame.file.slice(marker + 1).replace(/[?#].*$/, '')
      : normalizeSourcePath(frame.file);
    return {
      function: frame.function,
      file,
      line: frame.line,
      column: frame.column,
      inApp: inRepo && !file.includes('node_modules/'),
      mapped: inRepo,
    };
  });
}

/**
 * The frame to look at first: the top one in our own code. Written the way
 * the Issues screen shows it, e.g. `src/components/x.tsx:42 in saveNote`.
 */
export function culpritOf(frames: StackFrame[]): string | undefined {
  const frame = frames.find((entry) => entry.inApp && entry.mapped);
  if (!frame) return undefined;
  const where = `${frame.file}:${frame.line}`;
  return (frame.function ? `${where} in ${frame.function}` : where).slice(0, 300);
}
