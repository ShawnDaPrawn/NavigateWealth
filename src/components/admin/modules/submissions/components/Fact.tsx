import type { ReactNode } from 'react';

/** One labelled line in a `<dl>` on a submission's page. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 text-sm">
      <dt className="text-nw-text-3">{label}</dt>
      <dd className="m-0 whitespace-pre-wrap text-nw-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
