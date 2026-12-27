/** The Our Funds page's opening: what the page is, and how many funds it lists. */

export interface FundsHeroCount {
  value: number;
  label: string;
}

export function FundsHero({ counts }: { counts: readonly FundsHeroCount[] }) {
  return (
    <header className="nwfn-hero">
      <div className="nw-grid-bg" aria-hidden="true" />
      <div className="nw-wrap nwfn-hero-inner">
        <div className="nwfn-hero-words">
          <p className="nw-eyebrow nwfn-eyebrow">Our Funds</p>
          <h1 className="nwfn-title">
            Compare unit trusts and offshore funds{' '}
            <span className="nw-accent">from across the market</span>
          </h1>
          <p className="nwfn-lead">
            As independent financial advisers, we offer investors across South Africa a broad choice
            of funds from many different asset managers. Compare returns and fees, and open any
            fund’s latest fact sheet.
          </p>
        </div>
        {counts.length > 0 && (
          <dl className="nwfn-counts">
            {counts.map(({ value, label }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </header>
  );
}
