/**
 * A drafted will's words, laid out as they will be printed: the client reads
 * it in the portal, and an adviser reads a held will in the admin.
 */
import type { WrittenWill } from '../../../shared/wills/draft/writeWill';

export function WillText({ will, label }: { will: WrittenWill; label: string }) {
  return (
    <article
      aria-label={label}
      className="rounded-2xl border border-gray-200 bg-white px-4 py-6 font-serif text-[15px] leading-relaxed text-gray-900 sm:px-10 sm:py-10"
    >
      <h3 className="text-center text-lg font-semibold uppercase tracking-wide">{will.title}</h3>
      <p className="mt-4">{will.opening}</p>
      {will.clauses.map((clause) => (
        <section key={clause.number} className="mt-6">
          <h4 className="font-sans text-sm font-semibold uppercase tracking-wide text-purple-900">
            {clause.number}. {clause.heading}
          </h4>
          {clause.paragraphs.map((paragraph, index) => (
            <p key={index} className="mt-2 flex gap-3">
              <span className="shrink-0 tabular-nums text-gray-500">
                {clause.number}.{index + 1}
              </span>
              <span className="min-w-0 break-words">{paragraph}</span>
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
