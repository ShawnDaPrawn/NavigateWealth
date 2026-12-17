/**
 * Reading a fund's figures off its fact sheet.
 *
 *   POST /funds/library/:id/read-fact-sheet
 *        Fetch the fund's linked fact sheet, read its figures with the model,
 *        and check them (`checkReading`). Admins only, and metered like the
 *        server's other AI routes (`ai-usage-limit.ts`, surface
 *        `fund-fact-sheet`). Changes nothing: the answer is what the sheet
 *        says, the fund as it would be saved (`input`, null when a check
 *        fails) and the checks that failed (`problems`). The admin saves it
 *        through PUT /funds/library/:id like any other edit.
 *
 * Answers 404 for a fund it does not have, 400 `NO_FACT_SHEET_LINK` for a
 * fund with no link, and 422 `FACT_SHEET_UNREADABLE` with the reason when the
 * sheet cannot be fetched or read.
 */
import type { Hono, MiddlewareHandler } from 'npm:hono';

import { checkReading } from '../../../shared/funds/factSheet.ts';
import { FactSheetError, type FactSheetRead } from './fact-sheet-reader.ts';
import type { FundStore } from './fund-store.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FactSheetRouteDeps {
  store: () => FundStore;
  read: (url: string) => Promise<FactSheetRead>;
  /** Meters the model calls. */
  aiLimit: MiddlewareHandler;
  now?: () => Date;
}

export function registerFactSheetRoutes(
  app: Hono,
  adminGuard: MiddlewareHandler,
  deps: FactSheetRouteDeps,
): void {
  app.post('/funds/library/:id/read-fact-sheet', adminGuard, deps.aiLimit, async (c) => {
    const id = c.req.param('id');
    const [fund] = UUID.test(id) ? await deps.store().byIds([id]) : [];
    if (!fund) return c.json({ error: 'Unknown fund', code: 'NOT_FOUND' }, 404);
    if (!fund.factSheetUrl) {
      return c.json(
        { error: 'Add the fact sheet link and save the fund first', code: 'NO_FACT_SHEET_LINK' },
        400,
      );
    }
    try {
      const read = await deps.read(fund.factSheetUrl);
      const checked = checkReading(fund, read.reading, (deps.now ?? (() => new Date()))());
      return c.json({ reading: read.reading, sourceUrl: read.sourceUrl, ...checked });
    } catch (error) {
      if (error instanceof FactSheetError) {
        return c.json({ error: error.message, code: 'FACT_SHEET_UNREADABLE' }, 422);
      }
      throw error;
    }
  });
}
