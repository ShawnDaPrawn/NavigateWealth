/**
 * Product management → Fund library: the list, and the monthly update that
 * opens from it in its place. Which one is open is in the address
 * (`?funds=update`), so a link and the Back button work.
 */
import { useSearchParams } from 'react-router';

import { FundLibraryTab } from './FundLibraryTab';
import { MonthlyUpdate } from './MonthlyUpdate';

export function FundsTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view = searchParams.get('funds');
  const show = (next: 'update' | null) =>
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next) params.set('funds', next);
      else params.delete('funds');
      return params;
    });

  if (view === 'update') {
    return <MonthlyUpdate onBack={() => show(null)} />;
  }
  return <FundLibraryTab onOpenUpdate={() => show('update')} />;
}
