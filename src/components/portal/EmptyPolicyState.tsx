/**
 * Policies, before the practice has recorded any: what happens, and the
 * adviser one tap away. Below it the page lists every area to ask a quote in.
 */
import { Link } from 'react-router';

export function EmptyPolicyState() {
  return (
    <section className="rounded-lg border border-gray-200 bg-white px-5 py-6 sm:px-6">
      <h2 className="text-lg font-semibold text-gray-900">No policies on record yet</h2>
      <p className="mt-1 max-w-2xl text-sm text-gray-600">
        Your adviser adds the policies you hold through Navigate Wealth. They appear here, area by
        area, once they are recorded.
      </p>
      <Link
        to="/communication"
        className="mt-4 inline-flex min-h-[44px] items-center rounded border border-gray-200 px-4 text-sm font-medium text-gray-800 hover:bg-gray-50"
      >
        Message your adviser
      </Link>
    </section>
  );
}
