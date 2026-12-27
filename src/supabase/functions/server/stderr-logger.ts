/**
 * The server's logger.
 *
 * Supabase keeps only what a function writes through `console`. Until
 * 27 December 2026 this file wrote to `Deno.stderr` instead, so none of the
 * server's own lines could be read in production (docs/INCIDENTS.md).
 *
 * Warnings and errors are always written. The rest is written only while the
 * secret NW_LOG_LEVEL is `info`: Supabase drops a function's lines past 100 in
 * ten seconds, and the first to go would be the ones that matter.
 *
 * Every line passes through `hidePersonalDetails`. That is a net, not a
 * licence: a call never passes a name, a file name or a number of a client
 * (docs/GUIDELINES.md §12.2).
 */

import { ILogger, LogContext, LogLevel } from './shared-logger-types.ts';
import { hidePersonalDetails, sanitizeLogData } from './shared-logger-utils.ts';
import { getRequestContext } from './request-context.ts';

type Level = LogLevel | 'success';

/** Supabase cuts a line at 10,000 characters. */
const MAX_LINE = 9_000;

/** Call sites also pass a bare value or an error where a context belongs. */
function asContext(context: unknown): LogContext {
  if (context === undefined || context === null) return {};
  if (context instanceof Error) return { error: context };
  if (typeof context !== 'object' || Array.isArray(context)) return { detail: context };
  return context as LogContext;
}

function readable(value: unknown): string {
  try {
    return JSON.stringify(sanitizeLogData(value)) ?? '';
  } catch {
    return '[unreadable]';
  }
}

class ServerLogger implements ILogger {
  private write(level: Level, message: string, context: LogContext, error?: unknown): void {
    // Outside the Edge runtime (the test suites) there is no log to write to.
    if (typeof Deno === 'undefined') return;
    // A log line must never be the reason a request fails.
    try {
      const always = level === 'error' || level === 'warn';
      if (!always && Deno.env.get('NW_LOG_LEVEL') !== 'info') return;

      // Ties a request's lines together. Absent outside a request.
      const requestId = getRequestContext()?.requestId;
      const request = requestId ? ` [req:${requestId}]` : '';
      let line = `[${level.toUpperCase()}]${request} ${message}`;
      if (Object.keys(context).length > 0) line += ` | ${readable(context)}`;
      if (error) line += ` | ERROR: ${readable(error)}`;
      line = hidePersonalDetails(line.slice(0, 4 * MAX_LINE)).slice(0, MAX_LINE);

      // Not console.log or console.info: those are sent to console.error
      // (console-override.ts), which would file every note as an error.
      if (level === 'error') console.error(line);
      else console.warn(line);
    } catch {
      // Nowhere left to report it.
    }
  }

  info(message: string, context?: LogContext): void {
    this.write('info', message, asContext(context));
  }

  warn(message: string, context?: LogContext): void {
    this.write('warn', message, asContext(context));
  }

  error(message: string, error?: unknown, context?: LogContext): void {
    this.write('error', message, asContext(context), error);
  }

  debug(message: string, context?: LogContext): void {
    this.write('debug', message, asContext(context));
  }

  success(message: string, context?: LogContext): void {
    this.write('success', message, asContext(context));
  }

  /**
   * Create module-scoped logger
   */
  module(moduleName: string) {
    const named = (context?: LogContext) => ({ ...asContext(context), module: moduleName });
    return {
      info: (message: string, context?: LogContext) => this.info(message, named(context)),
      warn: (message: string, context?: LogContext) => this.warn(message, named(context)),
      error: (message: string, error?: unknown, context?: LogContext) =>
        this.error(message, error, named(context)),
      debug: (message: string, context?: LogContext) => this.debug(message, named(context)),
      success: (message: string, context?: LogContext) => this.success(message, named(context)),
    };
  }
}

export const logger = new ServerLogger();

export function createModuleLogger(moduleName: string) {
  return logger.module(moduleName);
}
