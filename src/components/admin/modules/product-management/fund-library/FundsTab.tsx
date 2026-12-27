/**
 * Product management → Fund library: the list, and the screens that open
 * from it in its place. Which one is open is in the address (`?funds=update`,
 * `?funds=paste`, `?funds=website`, `?funds=platform`), so a link and the Back button work.
 */
import { useSearchParams } from 'react-router';

import { FundLibraryTab } from './FundLibraryTab';
import { MonthlyUpdate } from './MonthlyUpdate';
import { PasteFigures } from './PasteFigures';
import { PlatformList } from './PlatformList';
import { WebsiteFunds } from './WebsiteFunds';

export function FundsTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('funds');
  const show = (next: 'update' | 'paste' | 'website' | 'platform' | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next) params.set('funds', next);
      else params.delete('funds');
      return params;
    });

  if (view === 'paste') return <PasteFigures onBack={() => show('update')} />;
  if (view === 'platform') return <PlatformList onBack={() => show(null)} />;
  if (view === 'website') return <WebsiteFunds onBack={() => show(null)} />;
  if (view === 'update') {
    return <MonthlyUpdate onBack={() => show(null)} onPaste={() => show('paste')} />;
  }
  return (
    <FundLibraryTab
      onOpenUpdate={() => show('update')}
      onOpenWebsite={() => show('website')}
      onOpenPlatform={() => show('platform')}
    />
  );
}
