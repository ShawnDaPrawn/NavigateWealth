/** The dark band that says how wide the fund range is and opens /our-funds. */
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { FUND_RANGE } from '../../config/companyFacts';
import '../styles/fund-range.css';

const COUNTS = [
  { value: FUND_RANGE.funds, label: 'funds' },
  { value: FUND_RANGE.managers, label: 'asset managers' },
] as const;

export function FundRangeBand() {
  return (
    <section className="nwfr" aria-labelledby="nwfr-title">
      <div className="nw-grid-bg" aria-hidden="true" />
      <div className="nw-wrap nwfr-inner">
        <div className="nwfr-words">
          <h2 id="nwfr-title" className="nwfr-title">
            {FUND_RANGE.claim} of <span className="nw-accent">unit trusts and offshore funds</span>
          </h2>
          <p className="nwfr-lead">
            We are independent, so we choose from the whole range, not one manager’s funds.
          </p>
          <Link className="nw-btn nwfr-action" to="/our-funds">
            See our funds
            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </Link>
        </div>
        <dl className="nwfr-counts">
          {COUNTS.map(({ value, label }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
