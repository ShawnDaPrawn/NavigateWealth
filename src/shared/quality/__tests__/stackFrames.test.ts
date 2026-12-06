import { describe, expect, it } from 'vitest';
import {
  culpritOf,
  describeServerFrames,
  isInAppSource,
  normalizeSourcePath,
  parseStackFrames,
} from '../stackFrames';

describe('parseStackFrames', () => {
  it('reads a Chrome stack', () => {
    const stack = [
      "TypeError: Cannot read properties of undefined (reading 'map')",
      '    at Xe (https://www.navigatewealth.co/assets/ClientsModule-BBgzBe3P.js:1:48213)',
      '    at async Promise.all (index 0)',
      '    at async https://www.navigatewealth.co/assets/index--g6o4yft.js:12:901',
      '    at new Qa (https://www.navigatewealth.co/assets/vendor-react-C1.js:2:77)',
      '    at Object.run [as handler] (https://www.navigatewealth.co/assets/a.js:3:4)',
      '    at eval (eval at <anonymous> (https://x.example/a.js:1:1), <anonymous>:1:1)',
    ].join('\n');
    expect(parseStackFrames(stack)).toEqual([
      {
        function: 'Xe',
        file: 'https://www.navigatewealth.co/assets/ClientsModule-BBgzBe3P.js',
        line: 1,
        column: 48213,
      },
      {
        function: undefined,
        file: 'https://www.navigatewealth.co/assets/index--g6o4yft.js',
        line: 12,
        column: 901,
      },
      {
        function: 'Qa',
        file: 'https://www.navigatewealth.co/assets/vendor-react-C1.js',
        line: 2,
        column: 77,
      },
      {
        function: 'Object.run',
        file: 'https://www.navigatewealth.co/assets/a.js',
        line: 3,
        column: 4,
      },
    ]);
  });

  it('reads a Firefox or Safari stack', () => {
    const stack = [
      'Xe@https://www.navigatewealth.co/assets/ClientsModule-BBgzBe3P.js:1:48213',
      '@https://www.navigatewealth.co/assets/index--g6o4yft.js:12:901',
      'load/<@https://www.navigatewealth.co/assets/a.js:3:4',
      '[native code]',
    ].join('\n');
    expect(
      parseStackFrames(stack).map((frame) => [frame.function, frame.line, frame.column]),
    ).toEqual([
      ['Xe', 1, 48213],
      [undefined, 12, 901],
      ['load', 3, 4],
    ]);
  });

  it('stops at the limit and skips absurd lines', () => {
    const line = '    at f (https://x.example/a.js:1:1)';
    const stack = [`    at f (https://x.example/${'a'.repeat(2000)}.js:1:1)`]
      .concat(Array.from({ length: 50 }, () => line))
      .join('\n');
    expect(parseStackFrames(stack)).toHaveLength(30);
    expect(parseStackFrames(stack, 3)).toHaveLength(3);
    expect(parseStackFrames(undefined)).toEqual([]);
    expect(parseStackFrames('Error: just a message')).toEqual([]);
  });
});

describe('normalizeSourcePath', () => {
  it('turns a source-map path into a path in the repository', () => {
    expect(normalizeSourcePath('../../src/components/admin/X.tsx')).toBe(
      'src/components/admin/X.tsx',
    );
    expect(normalizeSourcePath('../../node_modules/react-dom/cjs/react-dom.js')).toBe(
      'node_modules/react-dom/cjs/react-dom.js',
    );
    expect(normalizeSourcePath('/home/build/app/src/utils/a.ts?v=3')).toBe('src/utils/a.ts');
    expect(normalizeSourcePath('webpack:///./lib/thing.js')).toBe('lib/thing.js');
  });

  it('knows our own code from a dependency', () => {
    expect(isInAppSource('src/components/X.tsx')).toBe(true);
    expect(isInAppSource('node_modules/react/index.js')).toBe(false);
    expect(isInAppSource('lib/thing.js')).toBe(false);
  });
});

describe('describeServerFrames', () => {
  it('reads a Deno stack without a source map', () => {
    const stack = [
      'TypeError: rows.map is not a function',
      '    at listTasks (file:///var/tmp/sb-compile-edge-runtime/source/src/supabase/functions/server/tasks-routes.ts:88:21)',
      '    at async dispatch (https://jsr.io/@hono/hono/4.13.18/src/compose.ts:51:17)',
    ].join('\n');
    const frames = describeServerFrames(stack);
    expect(frames[0]).toEqual({
      function: 'listTasks',
      file: 'src/supabase/functions/server/tasks-routes.ts',
      line: 88,
      column: 21,
      inApp: true,
      mapped: true,
    });
    expect(frames[1]).toMatchObject({ function: 'dispatch', inApp: false, mapped: false });
    expect(culpritOf(frames)).toBe('src/supabase/functions/server/tasks-routes.ts:88 in listTasks');
  });
});

describe('culpritOf', () => {
  it('is the top frame in our own code', () => {
    expect(
      culpritOf([
        { file: 'node_modules/react-dom/x.js', line: 1, inApp: false, mapped: true },
        { file: 'src/a.tsx', line: 42, function: 'saveNote', inApp: true, mapped: true },
        { file: 'src/b.tsx', line: 7, inApp: true, mapped: true },
      ]),
    ).toBe('src/a.tsx:42 in saveNote');
    expect(culpritOf([{ file: 'src/b.tsx', line: 7, inApp: true, mapped: true }])).toBe(
      'src/b.tsx:7',
    );
  });

  it('is nothing when no frame could be mapped to our code', () => {
    expect(culpritOf([])).toBeUndefined();
    expect(
      culpritOf([{ file: 'https://x.example/a.js', line: 1, inApp: false, mapped: false }]),
    ).toBeUndefined();
  });
});
