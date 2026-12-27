/** The Our Funds page's opening: how wide the range is, and how many funds it lists. */
import { FUND_RANGE } from '../../config/companyFacts';
import { countText } from './fundsModel';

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
            {FUND_RANGE.claim} of <span className="nw-accent">unit trusts and offshore funds</span>
          </h1>
          <p className="nwfn-lead">
            We are independent financial advisers, so we are not tied to one asset manager. Wherever
            you are in South Africa, we can draw on this whole range to build a plan that suits you.
          </p>
        </div>
        {counts.length > 0 && (
          <dl className="nwfn-counts">
            {counts.map(({ value, label }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{countText(value)}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </header>
  );
}
