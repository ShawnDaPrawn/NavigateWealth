/**
 * Which will drafting the Get a Quote page's "Draft My Will" opens.
 *
 * While the will builder is switched on for clients (`GET /wills/status`),
 * the visitor's questionnaire (`VisitorWillPage`), after the lead is
 * captured. Otherwise, and whenever the setting cannot be read, the form it
 * has always opened (`WillDraftingFlow`).
 */
import { willsApi } from '../../../utils/wills/willsApi';

/** The lead's product, as the form has always named it. */
export const WILL_LEAD_PRODUCT = 'Last Will & Testament';

/** Whether "Draft My Will" opens the questionnaire. Never rejects. */
export function willBuilderOpenToVisitors(): Promise<boolean> {
  return willsApi.status().then(
    (status) => status.enabled === true,
    () => false,
  );
}
