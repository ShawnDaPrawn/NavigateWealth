/**
 * What is waiting for the client: documents to sign and requests under way.
 * The Documents page lists them; Home folds them into "What's next".
 */
import { Link } from 'react-router';
import { Pill } from '../ui/NwParts';
import { BTN_P, BTN_S, CARD, CARD_B, CARD_H, COUNT, H2, META, ROWS, ROW, STRONG } from '../ui/nw';

export interface WaitingItem {
  id: string;
  kind: 'Sign' | 'In progress';
  title: string;
  detail?: string;
  action: string;
  href: string;
}

export function WaitingCard({ items }: { items: WaitingItem[] }) {
  return (
    <section aria-labelledby="waiting-title" className={`${CARD} lg:col-span-2`}>
      <div className={CARD_H}>
        <h2 id="waiting-title" className={`${H2} flex items-center gap-2`}>
          Waiting for you
        </h2>
        {items.length > 0 && <span className={COUNT}>{items.length}</span>}
      </div>
      {items.length === 0 ? (
        <p className={`${CARD_B} ${META}`}>Nothing is waiting for you.</p>
      ) : (
        <ul className={ROWS}>
          {items.map((item) => (
            <li key={item.id} className={`${ROW} flex-wrap`}>
              <Pill tone={item.kind === 'Sign' ? 'warn' : 'info'}>{item.kind}</Pill>
              <span className="flex min-w-0 flex-[1_1_260px] flex-col">
                <span className={STRONG}>{item.title}</span>
                {item.detail && <span className={META}>{item.detail}</span>}
              </span>
              <Link to={item.href} className={item.kind === 'Sign' ? BTN_P : BTN_S}>
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
