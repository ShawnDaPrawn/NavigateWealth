import { describe, expect, it } from 'vitest';
import {
  RUNTIME_REPORTER_VERSION,
  isDefinitiveStaleChunkText,
  isStaleChunkText,
  isThirdPartyRuntimeNoise,
  runtimeReportNoise,
} from '../runtimeNoise';

describe('stale-chunk text', () => {
  it('recognises a lazy export read off a module that never loaded', () => {
    expect(
      isDefinitiveStaleChunkText("Cannot read properties of undefined (reading 'NavigatorHeader')"),
    ).toBe(true);
    expect(
      isDefinitiveStaleChunkText("Cannot read properties of undefined (reading 'default')"),
    ).toBe(true);
  });

  it("recognises Vite's failed stylesheet preload", () => {
    expect(
      isDefinitiveStaleChunkText('Unable to preload CSS for /assets/navigator-CXRod_rI.css'),
    ).toBe(true);
  });

  it('leaves an ordinary undefined read alone', () => {
    expect(isDefinitiveStaleChunkText("Cannot read properties of undefined (reading 'map')")).toBe(
      false,
    );
    expect(
      isDefinitiveStaleChunkText("Cannot read properties of undefined (reading 'workerSrc')"),
    ).toBe(false);
  });

  it('treats the minified lazy invariant as stale but not definitive', () => {
    const text = 'Minified React error #306; visit https://reactjs.org/…';
    expect(isStaleChunkText(text)).toBe(true);
    expect(isDefinitiveStaleChunkText(text)).toBe(false);
  });
});

describe('third-party noise', () => {
  it('recognises scripts an in-app browser injects', () => {
    expect(
      isThirdPartyRuntimeNoise('Object Not Found Matching Id:1, MethodName:update, ParamCount:4'),
    ).toBe(true);
    expect(isThirdPartyRuntimeNoise('Error invoking postMessage: Java object is gone')).toBe(true);
    expect(
      isThirdPartyRuntimeNoise('x is not a function', 'at f (iabjs://logger_android:1:2)'),
    ).toBe(true);
  });

  it("recognises Chrome's ResizeObserver notice", () => {
    expect(isThirdPartyRuntimeNoise('ResizeObserver loop limit exceeded')).toBe(true);
    expect(
      isThirdPartyRuntimeNoise('ResizeObserver loop completed with undelivered notifications.'),
    ).toBe(true);
  });

  it('leaves our own errors alone', () => {
    expect(isThirdPartyRuntimeNoise('Object not found', 'at a (https://app/assets/x.js:1:2)')).toBe(
      false,
    );
  });
});

describe('runtimeReportNoise', () => {
  it('names why a report is dropped', () => {
    expect(
      runtimeReportNoise({ kind: 'handled-error', message: 'Importing a module script failed.' }),
    ).toBe('stale-chunk');
    expect(
      runtimeReportNoise({ kind: 'window-error', message: 'ResizeObserver loop limit exceeded' }),
    ).toBe('third-party-script');
    expect(runtimeReportNoise({ kind: 'api-failure', message: 'Failed to fetch' })).toBe(
      'unconfirmed-network',
    );
  });

  it('keeps a network failure the reporter confirmed', () => {
    expect(
      runtimeReportNoise({
        kind: 'api-failure',
        message: 'Failed to fetch',
        reporterVersion: RUNTIME_REPORTER_VERSION,
      }),
    ).toBeNull();
  });

  it('keeps a gateway error whatever sent it', () => {
    expect(
      runtimeReportNoise({ kind: 'api-failure', message: 'POST /x returned 546', statusCode: 546 }),
    ).toBeNull();
  });

  it('keeps an ordinary crash and tolerates junk', () => {
    expect(
      runtimeReportNoise({
        kind: 'react-error-boundary',
        message: "Cannot read properties of undefined (reading 'map')",
      }),
    ).toBeNull();
    expect(runtimeReportNoise({ kind: 7, message: null, stack: {} })).toBeNull();
  });
});
