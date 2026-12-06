/**
 * Looking a bundle position up in a source map (version 3).
 *
 * A source map's `mappings` string is a run of base64 VLQ numbers. The usual
 * libraries decode all of it into arrays first, which for a megabyte of
 * mappings costs tens of megabytes and most of an Edge Function's CPU budget.
 * A stack trace asks about a handful of positions, so this walks the string
 * once, keeps only the running totals the format requires, and remembers the
 * last segment at or before each position asked about.
 *
 * Pure. No I/O. Lines and columns are 1-based on both sides, as stack traces
 * print them.
 */

export interface SourceMapData {
  sources: string[];
  names?: string[];
  mappings: string;
  sourceRoot?: string;
}

export interface GeneratedPosition {
  line: number;
  column: number;
}

export interface OriginalPosition {
  source: string;
  line: number;
  column: number;
  /** The identifier at that position in the original source, when recorded. */
  name?: string;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DIGIT = new Int8Array(128).fill(-1);
for (let index = 0; index < BASE64.length; index += 1) DIGIT[BASE64.charCodeAt(index)] = index;

const SEMICOLON = 59;
const COMMA = 44;

/** A source map as parsed JSON, or null when it is not one this can read. */
export function asSourceMap(value: unknown): SourceMapData | null {
  if (!value || typeof value !== 'object') return null;
  const map = value as Record<string, unknown>;
  // An index map ("sections") is something Vite never emits for a chunk.
  if (typeof map.mappings !== 'string' || !Array.isArray(map.sources)) return null;
  return {
    mappings: map.mappings,
    sources: map.sources.map((source) => (typeof source === 'string' ? source : '')),
    names: Array.isArray(map.names)
      ? map.names.map((name) => (typeof name === 'string' ? name : ''))
      : [],
    sourceRoot: typeof map.sourceRoot === 'string' ? map.sourceRoot : undefined,
  };
}

interface Target {
  index: number;
  line: number;
  column: number;
  found: boolean;
  hasSource: boolean;
  source: number;
  originalLine: number;
  originalColumn: number;
  name: number;
}

/**
 * The original position for each generated position, in the order asked.
 * `null` where the map says nothing (generated code with no source, or a
 * position before the first mapping on its line).
 */
export function lookupOriginalPositions(
  map: SourceMapData,
  positions: GeneratedPosition[],
): Array<OriginalPosition | null> {
  const results: Array<OriginalPosition | null> = positions.map(() => null);
  const byLine = new Map<number, Target[]>();
  let lastLine = -1;
  positions.forEach((position, index) => {
    const line = Math.floor(position.line) - 1;
    const column = Math.floor(position.column) - 1;
    if (!(line >= 0) || !(column >= 0)) return;
    const target: Target = {
      index,
      line,
      column,
      found: false,
      hasSource: false,
      source: 0,
      originalLine: 0,
      originalColumn: 0,
      name: -1,
    };
    const onLine = byLine.get(line);
    if (onLine) onLine.push(target);
    else byLine.set(line, [target]);
    if (line > lastLine) lastLine = line;
  });
  if (byLine.size === 0) return results;

  const { mappings } = map;
  let line = 0;
  let targets = byLine.get(0);
  let generatedColumn = 0;
  let source = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let name = 0;

  // The segment being read: up to five numbers.
  const fields = [0, 0, 0, 0, 0];
  let fieldCount = 0;
  let value = 0;
  let shift = 0;

  const endSegment = () => {
    if (fieldCount === 0) return;
    generatedColumn += fields[0];
    const hasSource = fieldCount >= 4;
    const hasName = fieldCount >= 5;
    if (hasSource) {
      source += fields[1];
      originalLine += fields[2];
      originalColumn += fields[3];
      if (hasName) name += fields[4];
    }
    fieldCount = 0;
    if (!targets) return;
    for (const target of targets) {
      // Segments on a line are in column order, so the last one at or before
      // the position is the one that covers it.
      if (generatedColumn > target.column) continue;
      target.found = true;
      target.hasSource = hasSource;
      target.source = source;
      target.originalLine = originalLine;
      target.originalColumn = originalColumn;
      target.name = hasName ? name : -1;
    }
  };

  for (let at = 0; at < mappings.length; at += 1) {
    const code = mappings.charCodeAt(at);
    if (code === SEMICOLON) {
      endSegment();
      line += 1;
      if (line > lastLine) break;
      generatedColumn = 0;
      targets = byLine.get(line);
      continue;
    }
    if (code === COMMA) {
      endSegment();
      continue;
    }
    const digit = code < 128 ? DIGIT[code] : -1;
    if (digit < 0) return results; // Not a mappings string. Say nothing.
    value += (digit & 31) * 2 ** shift;
    if (digit & 32) {
      shift += 5;
      continue;
    }
    const negative = value % 2 === 1;
    const magnitude = Math.floor(value / 2);
    if (fieldCount < 5) fields[fieldCount] = negative ? -magnitude : magnitude;
    fieldCount += 1;
    value = 0;
    shift = 0;
  }
  endSegment();

  const root = map.sourceRoot ? map.sourceRoot.replace(/\/?$/, '/') : '';
  for (const onLine of byLine.values()) {
    for (const target of onLine) {
      if (!target.found || !target.hasSource) continue;
      const path = map.sources[target.source];
      if (typeof path !== 'string' || !path) continue;
      const identifier = target.name >= 0 ? map.names?.[target.name] : undefined;
      results[target.index] = {
        source: root + path,
        line: target.originalLine + 1,
        column: target.originalColumn + 1,
        name: identifier || undefined,
      };
    }
  }
  return results;
}
