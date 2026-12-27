/**
 * Whose half-filled quote answers this browser tab holds.
 *
 * The quote forms keep their answers in sessionStorage, so a reload does not
 * lose them. They include health, income and contact details, and sessionStorage
 * outlives a sign-out: on a shared computer the next person opened the same form
 * and read them.
 *
 * Loaded with the app shell, so it imports nothing. A test holds the list below
 * to the keys the quote code really uses.
 */
export const QUOTE_ANSWER_KEYS = [
  'nw_quote_gateway',
  'nw_product_quote', // One entry for each service, `nw_product_quote_<service>`.
  'nw_risk_quote_draft',
  'nw_medical_aid_quote_draft',
  'nw_tax_planning_quote_draft',
  'nw_retirement_quote_draft',
  'nw_employee_benefits_quote_draft',
  'nw_investment_quote_draft',
  'nw_estate_planning_quote_draft',
];

/** The person who was signed in. A visitor's answers have no owner. */
const OWNER_KEY = 'nw_quote_answers_owner';

/**
 * Call with the signed-in person's id, or with null once it is known that nobody
 * is signed in. Answers given under someone else's sign-in are removed. The
 * owner is stored beside them because a tab the browser had put to sleep never
 * sees the sign-out: it finds out here, on its next load.
 */
export function keepQuoteAnswersFor(userId: string | null): void {
  try {
    const owner = sessionStorage.getItem(OWNER_KEY);
    if (owner && owner !== userId) {
      Object.keys(sessionStorage)
        .filter((key) => QUOTE_ANSWER_KEYS.some((k) => key === k || key.startsWith(`${k}_`)))
        .forEach((key) => sessionStorage.removeItem(key));
    }
    if (userId) sessionStorage.setItem(OWNER_KEY, userId);
    else sessionStorage.removeItem(OWNER_KEY);
  } catch {
    // Storage is blocked, so the forms could not store anything either.
  }
}
