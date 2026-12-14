/**
 * The choice offered when a person signs in with answers kept on their
 * account and other answers, given before they signed in, on this device.
 *
 * The kept answers stay unless the person chooses the device's. That
 * replaces what is on their account, so it is asked twice.
 */
import { useState } from 'react';

import { Button } from '../../ui/button';

interface VisitorAnswersNoticeProps {
  onUse: () => void;
  onDrop: () => void;
}

export function VisitorAnswersNotice({ onUse, onDrop }: VisitorAnswersNoticeProps) {
  const [asking, setAsking] = useState(false);

  return (
    <section
      aria-labelledby="visitor-answers-heading"
      className="mb-4 rounded-2xl border border-purple-200 bg-purple-50/60 p-4"
    >
      <p id="visitor-answers-heading" className="text-sm font-semibold text-gray-900">
        You also answered on this device before you signed in
      </p>
      <p className="mt-1 text-sm text-gray-700">
        {asking
          ? 'The answers from this device replace the answers saved to your account. The saved answers cannot be brought back.'
          : 'We opened the answers saved to your account. You can use the answers from this device instead.'}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        {asking ? (
          <>
            <Button type="button" className="h-[44px] sm:h-10" onClick={onUse}>
              Replace my saved answers
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-[44px] sm:h-10"
              onClick={() => setAsking(false)}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              className="h-[44px] sm:h-10"
              onClick={() => setAsking(true)}
            >
              Use the answers from this device
            </Button>
            <Button type="button" variant="outline" className="h-[44px] sm:h-10" onClick={onDrop}>
              Keep my saved answers
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
