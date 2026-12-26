/** Funds whose figures were not taken, each with the reason. */
export interface Refusal {
  key: string;
  /** The fund, or where in the text it was. */
  what: string;
  reason: string;
}

export function Refusals({ title, refused }: { title: string; refused: Refusal[] }) {
  if (refused.length === 0) return null;
  return (
    <section
      role="status"
      className="rounded-[4px] border border-amber-200 bg-nw-amber-100 px-4 py-3 text-sm text-nw-amber-700"
    >
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="mt-1 space-y-1">
        {refused.map((r) => (
          <li key={r.key}>
            <span className="font-medium">{r.what}.</span> {r.reason}
          </li>
        ))}
      </ul>
    </section>
  );
}
