import { describe, expect, it } from 'vitest';
import {
  asSourceMap,
  lookupOriginalPositions,
  type GeneratedPosition,
  type OriginalPosition,
  type SourceMapData,
} from '../sourceMapLookup';
import fixture from './fixtures/sourceMapLookup.fixture.json';

interface Case {
  code: string;
  map: SourceMapData;
  positions: GeneratedPosition[];
  expected: Array<OriginalPosition | null>;
}

const cases = fixture as unknown as { minified: Case; lines: Case };

describe('lookupOriginalPositions', () => {
  it('agrees with a reference decoder across a one-line minified bundle', () => {
    const { map, positions, expected } = cases.minified;
    expect(positions.length).toBeGreaterThan(30);
    expect(lookupOriginalPositions(map, positions)).toEqual(expected);
  });

  it('agrees with a reference decoder across a bundle of many lines', () => {
    const { map, positions, expected } = cases.lines;
    expect(new Set(positions.map((position) => position.line)).size).toBeGreaterThan(5);
    expect(lookupOriginalPositions(map, positions)).toEqual(expected);
  });

  it('answers in the order asked, whatever order that is', () => {
    const { map, positions, expected } = cases.lines;
    const order = positions.map((_, index) => index).reverse();
    const answers = lookupOriginalPositions(
      map,
      order.map((index) => positions[index]),
    );
    expect(answers).toEqual(order.map((index) => expected[index]));
  });

  it('finds the throw statement of the original function', () => {
    const { code, map } = cases.minified;
    const [found] = lookupOriginalPositions(map, [{ line: 1, column: code.indexOf('throw') + 1 }]);
    expect(found).toMatchObject({ source: '../../src/notes/saveNote.ts', line: 3 });
  });

  it('says nothing for a position the map does not cover', () => {
    const { map } = cases.lines;
    expect(lookupOriginalPositions(map, [{ line: 900, column: 1 }])).toEqual([null]);
    expect(lookupOriginalPositions(map, [{ line: 0, column: 5 }])).toEqual([null]);
    expect(lookupOriginalPositions(map, [{ line: 1, column: 0 }])).toEqual([null]);
    expect(lookupOriginalPositions(map, [{ line: Number.NaN, column: 3 }])).toEqual([null]);
    expect(lookupOriginalPositions(map, [])).toEqual([]);
  });

  it('says nothing for a segment that names no source', () => {
    // "A" is a one-field segment: generated column 0, no source.
    const map: SourceMapData = { sources: ['a.ts'], mappings: 'A,EAAA' };
    expect(lookupOriginalPositions(map, [{ line: 1, column: 1 }])).toEqual([null]);
    expect(lookupOriginalPositions(map, [{ line: 1, column: 3 }])).toEqual([
      { source: 'a.ts', line: 1, column: 1 },
    ]);
  });

  it('gives up quietly on text that is not a mappings string', () => {
    const map: SourceMapData = { sources: ['a.ts'], mappings: 'AAAA,<script>' };
    expect(lookupOriginalPositions(map, [{ line: 1, column: 50 }])).toEqual([null]);
  });

  it('puts the source root in front of the source', () => {
    const map: SourceMapData = { sources: ['a.ts'], mappings: 'AAAA', sourceRoot: 'webpack://app' };
    expect(lookupOriginalPositions(map, [{ line: 1, column: 1 }])[0]?.source).toBe(
      'webpack://app/a.ts',
    );
  });

  it('survives an index past the end of the sources', () => {
    // Source index 5 in a map with one source.
    const map: SourceMapData = { sources: ['a.ts'], mappings: 'AKAA' };
    expect(lookupOriginalPositions(map, [{ line: 1, column: 1 }])).toEqual([null]);
  });
});

describe('asSourceMap', () => {
  it('accepts a version 3 map and tidies it', () => {
    expect(asSourceMap({ version: 3, sources: ['a.ts', 7], mappings: 'AAAA' })).toEqual({
      sources: ['a.ts', ''],
      names: [],
      mappings: 'AAAA',
      sourceRoot: undefined,
    });
  });

  it('refuses anything else', () => {
    expect(asSourceMap(null)).toBeNull();
    expect(asSourceMap('{"mappings":""}')).toBeNull();
    expect(asSourceMap({ sources: ['a.ts'] })).toBeNull();
    expect(asSourceMap({ version: 3, sections: [] })).toBeNull();
  });
});
