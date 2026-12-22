/**
 * Whether the signing page is laid out for a phone: 640px wide or less, the
 * width at which esign.css turns every dialog into a bottom sheet. On a phone
 * the signer types into the field sheet (ESignFieldSheet), not into a box the
 * size of the field on the page.
 */
import { useEffect, useState } from 'react';

export const PHONE_QUERY = '(max-width: 640px)';

function matches() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(PHONE_QUERY).matches
    : false;
}

export function usePhoneLayout(): boolean {
  const [phone, setPhone] = useState(matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return phone;
}
