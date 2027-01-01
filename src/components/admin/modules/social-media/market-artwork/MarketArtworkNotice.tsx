/** On the Assets tab: artwork was made by itself and somebody has to look at it. */
import { DsButton, Notice } from '../../../layout/page';
import { countWaiting } from './marketArtworkModel';
import { useMarketArtwork } from './useMarketArtwork';

export function MarketArtworkNotice({ onOpen }: { onOpen: () => void }) {
  const waiting = countWaiting(useMarketArtwork().data?.runs ?? []);
  if (waiting === 0) return null;
  return (
    <Notice
      kind="attention"
      className="mb-4"
      title={`Artwork about ${waiting === 1 ? 'a market event' : `${waiting} market events`} waits for your approval.`}
      action={
        <DsButton size="sm" onClick={onOpen}>
          Look at it
        </DsButton>
      }
    />
  );
}
