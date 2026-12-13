/**
 * WillBuilderSwitch — whether clients may use the will builder.
 *
 * The builder is off for clients until an admin switches it on here; admins
 * can use it either way, which is how it is checked before it opens. The
 * setting is kept by the will builder's own Edge Function, which writes every
 * change to the audit trail and reads the setting on every client request
 * (ROADMAP §9d, item 12). Both directions ask first: switching on puts a will
 * in front of clients, switching off stops a client part-way through.
 *
 * Guidelines: §8.5, §23.2
 */

import { ScrollText } from 'lucide-react';

import { Switch } from '../../../../ui/switch';
import { cn } from '../../../../ui/utils';
import { useConfirm } from '../../../layout/page';
import { useSetWillBuilder, useWillBuilderSetting } from '../hooks';
import { formatDate } from '../format';

export function WillBuilderSwitch() {
  const { data: setting, isLoading, isError, refetch } = useWillBuilderSetting();
  const save = useSetWillBuilder();
  const { confirm, confirmDialog } = useConfirm();

  const enabled = setting?.enabled === true;
  const failed = isError && !setting;
  const locked = isLoading || failed || save.isPending;

  const change = async (next: boolean) => {
    const ok = await confirm(
      next
        ? {
            title: 'Open the will builder to clients?',
            description:
              'Clients will see Draft My Will on their estate planning page, and can draft and issue their own will. Switch it on once an attorney has read the will’s fixed clauses and Wealthfront’s right to administer estates for a fee is confirmed.',
            confirmLabel: 'Switch on',
          }
        : {
            title: 'Switch the will builder off for clients?',
            description:
              'Clients lose the way in at once, and a client part-way through is told it is not available. Their answers and wills are kept.',
            confirmLabel: 'Switch off',
          },
    );
    if (ok) save.mutate(next);
  };

  return (
    <section
      className={cn(
        'rounded-xl border shadow-sm p-5 flex flex-col sm:flex-row sm:items-center gap-4 bg-white',
        enabled ? 'border-green-200' : 'border-gray-200',
      )}
      aria-labelledby="will-builder-switch-heading"
    >
      <div
        className={cn(
          'p-3 rounded-xl shrink-0 self-start sm:self-auto',
          enabled ? 'bg-green-50' : 'bg-gray-100',
        )}
      >
        <ScrollText
          aria-hidden="true"
          className={cn('h-6 w-6', enabled ? 'text-green-600' : 'text-gray-400')}
        />
      </div>
      <div className="flex-1 min-w-0">
        <h2 id="will-builder-switch-heading" className="text-base font-semibold text-gray-900">
          {isLoading
            ? 'Checking the will builder'
            : failed
              ? "Couldn't check whether the will builder is on"
              : enabled
                ? 'The will builder is open to clients'
                : 'The will builder is switched off for clients'}
        </h2>
        <p className="text-sm text-gray-500 mt-0.5">
          {failed && (
            <>
              The switch is locked until its state loads.{' '}
              <button
                type="button"
                onClick={() => void refetch()}
                className="font-medium text-nw-violet underline-offset-2 hover:underline"
              >
                Try again
              </button>{' '}
            </>
          )}
          When it is on, clients can answer the will questionnaire and have their will drafted from
          their estate planning page. Admins can use it either way.
          {setting?.updatedAt && (
            <span className="text-gray-400"> Last changed {formatDate(setting.updatedAt)}.</span>
          )}
        </p>
      </div>
      <label className="flex items-center gap-3 shrink-0 cursor-pointer min-h-[44px]">
        <span className="text-sm font-medium text-gray-700">
          {failed || isLoading ? '—' : enabled ? 'On' : 'Off'}
        </span>
        <Switch
          checked={enabled}
          onCheckedChange={(checked) => void change(checked)}
          disabled={locked}
          aria-label="Will builder for clients"
        />
      </label>
      {confirmDialog}
    </section>
  );
}
